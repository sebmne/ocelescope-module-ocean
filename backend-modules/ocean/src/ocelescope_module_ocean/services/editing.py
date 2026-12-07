"""The rules for making sOCELs and changing them."""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Protocol

from ocelescope_module_ocean.domain.classes import ClassChanges, Classes
from ocelescope_module_ocean.domain.errors import (
    AlreadyAnSocelError,
    EmptySocelError,
    FlowExistsError,
    FlowNotFoundError,
    InvalidFlowError,
    InvalidQuantitiesError,
    NoQuantitiesError,
    NotAnSocelError,
    NotAResourceError,
    NotLinkedError,
    UndefinedFlowsError,
    UnknownActivityError,
    UnknownTypeError,
    UnknownUnitError,
    UnusedFlowsError,
)
from ocelescope_module_ocean.domain.flows import (
    AttributeSource,
    CsvSource,
    Flow,
    FlowChange,
    StagedQuantities,
)
from ocelescope_module_ocean.domain.units import SYMBOLS


@dataclass(frozen=True)
class LogTypes:
    activities: frozenset[str]
    object_types: frozenset[str]


class LogDraft(Protocol):
    """A private copy of a log. Nothing is visible to others until it is saved."""

    @property
    def is_socel(self) -> bool:
        """Whether the log the draft is a copy of is an sOCEL."""
        ...

    def types(self) -> LogTypes: ...

    def linked_types(self, activity: str) -> frozenset[str]:
        """The types of the objects that events of the activity are related to."""
        ...

    def classes(self) -> Classes: ...

    def set_classes(self, classes: Classes) -> None: ...

    def flows(self) -> tuple[Flow, ...]: ...

    def remove_flows(self, names: Sequence[str]) -> None:
        """Remove flows, their quantities, the dummies only these used, and the
        classes of types that are gone with them."""
        ...

    def change_flows(self, changes: Sequence[FlowChange]) -> None:
        """Make all changes at once, so that flows can swap names."""
        ...

    def stage_csv(self, source: CsvSource, resource_types: Sequence[str]) -> None: ...

    def stage_attribute(self, source: AttributeSource, resource_types: Sequence[str]) -> None: ...

    def staged(self) -> StagedQuantities: ...

    def add_staged(self, flows: Sequence[Flow]) -> None:
        """Add the staged quantities with the dummies and relations they need, and
        `flows` as new definitions."""
        ...

    def has_quantities(self) -> bool: ...

    def save_as(self, name: str) -> str:
        """Save as a new log and return its id."""
        ...

    def save(self) -> None:
        """Replace the log this is a copy of."""
        ...


@dataclass(frozen=True)
class FlowAddition:
    """Where new quantities come from, and the definitions of the flows that are new."""

    flows: tuple[Flow, ...] = ()
    csv: CsvSource | None = None
    attributes: tuple[AttributeSource, ...] = ()

    @property
    def is_empty(self) -> bool:
        return not self.flows and self.csv is None and not self.attributes


@dataclass(frozen=True)
class SocelEdits:
    """Changes to an sOCEL. Classes come first, as they decide the origins of new
    quantities; then removals, changes, and additions of flows."""

    classes: ClassChanges = ClassChanges()
    removed: tuple[str, ...] = ()
    changed: tuple[FlowChange, ...] = ()
    added: FlowAddition = FlowAddition()


def derive_socel(draft: LogDraft, name: str, classes: ClassChanges, addition: FlowAddition) -> str:
    """Save an OCEL with classes and the addition as a new sOCEL, and return its id."""
    if draft.is_socel:
        raise AlreadyAnSocelError
    _classify(draft, classes)
    _add(draft, addition)
    return draft.save_as(name)


def edit_socel(draft: LogDraft, edits: SocelEdits) -> None:
    """Make all edits to the sOCEL itself, or none of them."""
    if not draft.is_socel:
        raise NotAnSocelError
    _change(draft, edits)
    if not edits.added.is_empty:
        _add(draft, edits.added)
    if not draft.has_quantities():
        raise EmptySocelError
    draft.save()


def check(draft: LogDraft, edits: SocelEdits) -> StagedQuantities:
    """What the edits would add to the log, with its issues; nothing is saved. New
    flows do not have to be defined yet."""
    _change(draft, edits)
    _stage(draft, edits.added)
    return draft.staged()


def _change(draft: LogDraft, edits: SocelEdits) -> None:
    """Make all edits but the additions."""
    _check_existing(draft.flows(), edits)
    _classify(draft, edits.classes)
    draft.remove_flows(edits.removed)
    draft.change_flows(edits.changed)


def _classify(draft: LogDraft, changes: ClassChanges) -> None:
    types = draft.types()
    unknown = (changes.events.keys() - types.activities) | (
        changes.objects.keys() - types.object_types
    )
    if unknown:
        raise UnknownTypeError(min(unknown))
    draft.set_classes(draft.classes().changed(changes))


def _check_existing(flows: Sequence[Flow], edits: SocelEdits) -> None:
    units = {flow.name: flow.unit for flow in flows}
    names = units.keys()
    edited = [*edits.removed, *(change.name for change in edits.changed)]
    for name in edited:
        if name not in names:
            raise FlowNotFoundError(name)
        if edited.count(name) > 1:
            raise InvalidFlowError(f"The flow {name!r} is edited more than once.")
    taken = set(names).difference(edited)
    for change in edits.changed:
        # A flow keeps the unit it has, whatever it is, until it gets another.
        if change.flow.unit != units[change.name]:
            _check_unit(change.flow.unit)
        if change.flow.name in taken:
            raise FlowExistsError(change.flow.name)
        taken.add(change.flow.name)


def _check_unit(unit: str) -> None:
    if unit not in SYMBOLS:
        raise UnknownUnitError(unit)


def _add(draft: LogDraft, addition: FlowAddition) -> None:
    existing = {flow.name for flow in draft.flows()}
    new: set[str] = set()
    for flow in addition.flows:
        if flow.name in existing:
            raise FlowExistsError(flow.name)
        if flow.name in new:
            raise InvalidFlowError(f"The flow {flow.name!r} is defined twice.")
        _check_unit(flow.unit)
        new.add(flow.name)

    _stage(draft, addition)
    staged = draft.staged()
    if staged.rows == 0:
        raise NoQuantitiesError
    if staged.issues:
        raise InvalidQuantitiesError(staged.issues)
    if undefined := staged.flows - existing - new:
        raise UndefinedFlowsError(undefined)
    if unused := new - staged.flows:
        raise UnusedFlowsError(unused)
    draft.add_staged(addition.flows)


def _stage(draft: LogDraft, addition: FlowAddition) -> None:
    resources = draft.classes().resource_types
    activities = draft.types().activities if addition.attributes else frozenset()
    for source in addition.attributes:
        if source.activity not in activities:
            raise UnknownActivityError(source.activity)
        if source.resource_type is None:
            continue
        if source.resource_type not in resources:
            raise NotAResourceError(source.resource_type)
        if source.resource_type not in draft.linked_types(source.activity):
            raise NotLinkedError(source.resource_type, source.activity)

    if addition.csv is not None:
        draft.stage_csv(addition.csv, resources)
    for source in addition.attributes:
        draft.stage_attribute(source, resources)

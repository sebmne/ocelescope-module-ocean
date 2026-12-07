from collections.abc import Sequence
from dataclasses import dataclass, field

import pytest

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
    OceanError,
    UndefinedFlowsError,
    UnknownActivityError,
    UnknownClassError,
    UnknownTypeError,
    UnknownUnitError,
    UnusedFlowsError,
)
from ocelescope_module_ocean.domain.flows import (
    AttributeSource,
    CsvSource,
    Flow,
    FlowChange,
    RowExample,
    RowIssue,
    StagedQuantities,
)
from ocelescope_module_ocean.services.editing import (
    FlowAddition,
    LogTypes,
    SocelEdits,
    check,
    derive_socel,
    edit_socel,
)

POWER = Flow("power", "energy", "kWh")
HEAT = Flow("heat", "energy", "kWh")
WATER = Flow("water", "material.auxiliary.fluid.water", "l")


@dataclass
class FakeDraft:
    existing: list[Flow] = field(default_factory=list)
    pending: StagedQuantities = StagedQuantities(1, frozenset({"power"}))
    empty: bool = False
    by_type: Classes = field(default_factory=Classes)
    calls: list[object] = field(default_factory=list)
    saved: list[str] = field(default_factory=list)

    @property
    def is_socel(self) -> bool:
        return bool(self.existing)

    def types(self) -> LogTypes:
        return LogTypes(frozenset({"mill"}), frozenset({"machine", "part"}))

    def linked_types(self, activity: str) -> frozenset[str]:
        return frozenset({"machine"})

    def classes(self) -> Classes:
        return self.by_type

    def set_classes(self, classes: Classes) -> None:
        self.by_type = classes

    def flows(self) -> tuple[Flow, ...]:
        return tuple(self.existing)

    def remove_flows(self, names: Sequence[str]) -> None:
        self.calls.append(("remove", *names))
        self.existing = [flow for flow in self.existing if flow.name not in names]

    def change_flows(self, changes: Sequence[FlowChange]) -> None:
        self.calls.append(("change", *changes))
        new = {change.name: change.flow for change in changes}
        self.existing = [new.get(flow.name, flow) for flow in self.existing]

    def stage_csv(self, source: CsvSource, resource_types: Sequence[str]) -> None:
        self.calls.append((source, *resource_types))

    def stage_attribute(self, source: AttributeSource, resource_types: Sequence[str]) -> None:
        self.calls.append((source, *resource_types))

    def staged(self) -> StagedQuantities:
        return self.pending

    def add_staged(self, flows: Sequence[Flow]) -> None:
        self.calls.append(("add", *flows))

    def has_quantities(self) -> bool:
        return not self.empty

    def save_as(self, name: str) -> str:
        self.saved.append(name)
        return "new-id"

    def save(self) -> None:
        self.saved.append("in place")


def test_deriving_stages_every_source_and_saves_a_new_log() -> None:
    draft = FakeDraft()
    source = AttributeSource("mill", "kwh", "power", "consumed", "machine")
    csv = CsvSource("csv")
    classes = ClassChanges(objects={"machine": "pr", "part": "hu"})

    created = derive_socel(draft, "plant", classes, FlowAddition((POWER,), csv, (source,)))

    assert created == "new-id"
    assert draft.calls == [(csv, "machine"), (source, "machine"), ("add", POWER)]
    assert draft.saved == ["plant"]


def test_only_an_ocel_is_derived_and_only_an_socel_is_edited() -> None:
    with pytest.raises(AlreadyAnSocelError):
        derive_socel(FakeDraft([POWER]), "new", ClassChanges(), FlowAddition(csv=CsvSource("")))
    with pytest.raises(NotAnSocelError):
        edit_socel(FakeDraft(), SocelEdits(added=FlowAddition((POWER,), CsvSource(""))))


def test_edits_are_made_in_order_and_saved_once() -> None:
    draft = FakeDraft([POWER, HEAT])
    rename = FlowChange("heat", POWER)
    csv = CsvSource("csv")

    # The name of the removed flow is free for the change that follows.
    edit_socel(
        draft, SocelEdits(removed=("power",), changed=(rename,), added=FlowAddition(csv=csv))
    )

    assert draft.calls == [("remove", "power"), ("change", rename), (csv,), ("add",)]
    assert draft.saved == ["in place"]


def test_flows_can_swap_names() -> None:
    draft = FakeDraft([POWER, HEAT])
    edit_socel(draft, SocelEdits(changed=(FlowChange("power", HEAT), FlowChange("heat", POWER))))
    assert draft.saved == ["in place"]


@pytest.mark.parametrize(
    ("edits", "error"),
    [
        (SocelEdits(removed=("water",)), FlowNotFoundError),
        (SocelEdits(changed=(FlowChange("water", WATER),)), FlowNotFoundError),
        (SocelEdits(changed=(FlowChange("power", HEAT),)), FlowExistsError),
        (
            SocelEdits(changed=(FlowChange("power", WATER), FlowChange("heat", WATER))),
            FlowExistsError,
        ),
        (SocelEdits(removed=("power",), changed=(FlowChange("power", WATER),)), InvalidFlowError),
    ],
)
def test_invalid_edits_change_nothing(edits: SocelEdits, error: type[OceanError]) -> None:
    draft = FakeDraft([POWER, HEAT])
    with pytest.raises(error):
        edit_socel(draft, edits)
    assert (draft.calls, draft.saved) == ([], [])


def test_classes_alone_can_be_edited_and_the_others_stay() -> None:
    draft = FakeDraft([POWER], by_type=Classes(events={"mill": "op"}))
    edit_socel(draft, SocelEdits(classes=ClassChanges(objects={"part": "hu"})))
    assert draft.by_type == Classes(events={"mill": "op"}, objects={"part": "hu"})
    assert draft.saved == ["in place"]


@pytest.mark.parametrize(
    "classes",
    [
        ClassChanges(events={"machine": "op"}),
        ClassChanges(objects={"mill": "hu"}),
        ClassChanges(objects={"ship": None}),
    ],
)
def test_only_types_of_the_log_are_classified(classes: ClassChanges) -> None:
    draft = FakeDraft([POWER])
    with pytest.raises(UnknownTypeError):
        edit_socel(draft, SocelEdits(classes=classes))
    assert draft.saved == []


@pytest.mark.parametrize("path", [None, "hu"])
def test_a_preferred_origin_is_a_process_resource(path: str | None) -> None:
    draft = FakeDraft([POWER], by_type=Classes(objects={"machine": "pr"}))
    source = AttributeSource("mill", "kwh", "power", "consumed", "machine")
    edits = SocelEdits(
        classes=ClassChanges(objects={"machine": path}),
        added=FlowAddition(attributes=(source,)),
    )
    with pytest.raises(NotAResourceError):
        edit_socel(draft, edits)
    assert (draft.calls[2:], draft.saved) == ([], [])


def test_a_source_names_an_activity_and_a_type_related_to_it() -> None:
    classes = Classes(objects={"machine": "pr", "part": "pr"})
    for source, error in (
        (AttributeSource("ship", "kwh", "power", "consumed"), UnknownActivityError),
        (AttributeSource("mill", "kwh", "power", "consumed", "part"), NotLinkedError),
    ):
        draft = FakeDraft([POWER], by_type=classes)
        with pytest.raises(error):
            edit_socel(draft, SocelEdits(added=FlowAddition(attributes=(source,))))
        assert draft.saved == []


def test_a_check_makes_the_edits_but_saves_nothing() -> None:
    draft = FakeDraft([POWER, HEAT], StagedQuantities(1, frozenset({"undefined"})))
    edits = SocelEdits(removed=("heat",), added=FlowAddition(csv=CsvSource("csv")))
    assert check(draft, edits) is draft.pending
    assert draft.calls[0] == ("remove", "heat")
    assert draft.saved == []


@pytest.mark.parametrize("unit", ["kwh", "KWh", "m³", "liter", "kg CO2"])
def test_a_new_flow_is_measured_in_one_of_the_units(unit: str) -> None:
    addition = FlowAddition((Flow("power", "energy", unit),), CsvSource("csv"))
    draft = FakeDraft()
    with pytest.raises(UnknownUnitError):
        derive_socel(draft, "new", ClassChanges(), addition)
    assert draft.saved == []


def test_a_flow_keeps_another_unit_but_cannot_be_given_one() -> None:
    old = Flow("old", "energy", "BTU")
    renamed = FlowChange("old", Flow("new", "energy", "BTU"))
    draft = FakeDraft([old])
    edit_socel(draft, SocelEdits(changed=(renamed,)))
    assert draft.saved == ["in place"]

    standard = FakeDraft([old])
    edit_socel(standard, SocelEdits(changed=(FlowChange("old", Flow("old", "energy", "MJ")),)))
    assert standard.saved == ["in place"]

    for flow in (Flow("old", "energy", "therm"), Flow("old", "energy", "btu")):
        other = FakeDraft([old])
        with pytest.raises(UnknownUnitError):
            edit_socel(other, SocelEdits(changed=(FlowChange("old", flow),)))
        assert (other.calls, other.saved) == ([], [])


def test_an_socel_is_not_left_without_quantities() -> None:
    draft = FakeDraft([POWER], empty=True)
    with pytest.raises(EmptySocelError):
        edit_socel(draft, SocelEdits(removed=("power",)))
    assert draft.saved == []


ISSUE = RowIssue("unknown_event", 2, (RowExample(1, {"event": "e9"}),))


@pytest.mark.parametrize(
    ("draft", "flows", "error"),
    [
        (FakeDraft([POWER]), (POWER,), FlowExistsError),
        (FakeDraft([HEAT]), (POWER, POWER), InvalidFlowError),
        (FakeDraft([POWER], StagedQuantities(0, frozenset())), (), NoQuantitiesError),
        (
            FakeDraft([POWER], StagedQuantities(2, frozenset({"power"}), (ISSUE,))),
            (),
            InvalidQuantitiesError,
        ),
        (FakeDraft([HEAT]), (), UndefinedFlowsError),
        (FakeDraft([HEAT]), (POWER, WATER), UnusedFlowsError),
    ],
)
def test_an_invalid_addition_is_not_saved(
    draft: FakeDraft, flows: tuple[Flow, ...], error: type[OceanError]
) -> None:
    with pytest.raises(error):
        edit_socel(draft, SocelEdits(added=FlowAddition(flows, CsvSource("csv"))))
    assert draft.saved == []


@pytest.mark.parametrize("values", [("", "energy", "kWh"), ("a", " ", "kWh"), ("a", "b", "")])
def test_a_flow_needs_a_name_a_type_and_a_unit(values: tuple[str, str, str]) -> None:
    with pytest.raises(InvalidFlowError):
        Flow(*values)


@pytest.mark.parametrize("path", ["water", "flow", "flow.energy", "Energy", "energy.", "pr"])
def test_the_type_of_a_flow_is_a_whole_path_of_its_taxonomy(path: str) -> None:
    with pytest.raises(UnknownClassError):
        Flow("name", path, "kg")

"""Flows and their quantities, q: E x O x F -> R.

A quantity is signed from the event's point of view: negative means the event
takes (consumes) the flow, positive means it produces it. The object is the
origin: the resource where the flow happens, or a dummy object.
"""

from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Literal

from ocelescope_module_ocean.domain.errors import (
    InvalidFlowError,
    UnknownClassError,
)
from ocelescope_module_ocean.domain.taxonomy import FLOW_TAXONOMY

type Direction = Literal["consumed", "produced"]
type UnlinkedOrigin = Literal["link", "dummy"]
type CsvForm = Literal["event", "interval"]
type CsvField = Literal["event", "object", "flow", "quantity", "start", "end"]
type RowIssueKind = Literal[
    "missing_event",
    "unknown_event",
    "missing_object",
    "unknown_object",
    "not_a_resource",
    "missing_flow",
    "invalid_quantity",
    "invalid_interval",
    "repeated_interval",
    "duplicate_quantity",
]


@dataclass(frozen=True)
class Flow:
    """A flow's definition. Its type is the path of any class of the flow taxonomy.

    A log can have flows in any unit; only those of `units.py` can be given to one.
    """

    name: str
    type: str
    unit: str

    def __post_init__(self) -> None:
        for part in ("name", "type", "unit"):
            value = getattr(self, part)
            if not isinstance(value, str) or not value.strip():
                raise InvalidFlowError(f"A flow needs a {part}.")
        if self.type not in FLOW_TAXONOMY:
            raise UnknownClassError(self.type)


@dataclass(frozen=True)
class FlowChange:
    """A new definition of the flow `name`. Its quantities stay as they are, also
    if the unit changes."""

    name: str
    flow: Flow


@dataclass(frozen=True)
class AttributeSource:
    """A numeric attribute of an activity's events read as amounts of a flow.

    Its amounts are not negative; `direction` gives them their sign. The origin is
    an object of `resource_type` related to the event, else any related process resource
    (the first by id if there are several), else a dummy object.
    """

    activity: str
    attribute: str
    flow: str
    direction: Direction
    resource_type: str | None = None


@dataclass(frozen=True)
class CsvSource:
    """The text of a CSV file, in one of two forms. Every object it names has to be
    a process resource.

    `columns` gives the column of every field; without it, columns have the names
    of their fields. `flow_names` gives the names that flows in the file get;
    others keep theirs.

    With the fields event, flow, quantity and optionally object, a row belongs to
    an event. Its object is the origin; if the two are not related, `unlinked` says
    whether to relate them or use a dummy object. Without an object, the event's
    only related process resource is the origin if `infer_origin` is set. A dummy object is
    the origin otherwise.

    With the fields object, flow, start, end and quantity, a row belongs to an
    interval, for which a dummy event related to the object is created.
    """

    content: str
    unlinked: UnlinkedOrigin = "link"
    infer_origin: bool = True
    columns: Mapping[CsvField, str] | None = None
    flow_names: Mapping[str, str] = field(default_factory=dict[str, str])


@dataclass(frozen=True)
class CsvPreview:
    """The columns of a CSV file, and the values of its first rows."""

    columns: tuple[str, ...]
    rows: tuple[tuple[str, ...], ...]


@dataclass(frozen=True)
class CsvFlow:
    """The name of a flow in a CSV file, and how many rows have it."""

    name: str
    rows: int


@dataclass(frozen=True)
class RowExample:
    """A row with an issue: its number in the CSV file if it is from there, and what
    it has. Quantities and times are as they were written."""

    row: int | None
    values: Mapping[CsvField, str]

    @property
    def label(self) -> str:
        return f"row {self.row}" if self.row is not None else self.values.get("event", "")


@dataclass(frozen=True)
class RowIssue:
    """`object_type` is that of the objects that are no process resources."""

    kind: RowIssueKind
    rows: int
    examples: tuple[RowExample, ...]
    object_type: str | None = None


@dataclass(frozen=True)
class StagedOrigin:
    """How many quantities of a flow have their origin at objects of a type, or at
    dummy objects if there is none."""

    flow: str
    object_type: str | None
    quantities: int


@dataclass(frozen=True)
class CsvFacts:
    """What a CSV file holds: its form, how many rows name a resource their event is
    not related to, how many rows of events name no object, and the origins of its
    quantities."""

    form: CsvForm
    unlinked: int = 0
    without_object: int = 0
    origins: tuple[StagedOrigin, ...] = ()


@dataclass(frozen=True)
class StagedQuantities:
    """What is about to be added to a log. Rows with an issue can lack an origin."""

    rows: int
    flows: frozenset[str]
    issues: tuple[RowIssue, ...] = ()
    origins: tuple[StagedOrigin, ...] = ()
    csv: CsvFacts | None = None

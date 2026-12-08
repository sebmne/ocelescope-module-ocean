"""Requests and responses, in camelCase. Responses are read off domain values."""

from datetime import datetime
from typing import Annotated, Self

from pydantic import BaseModel, ConfigDict, StringConstraints
from pydantic.alias_generators import to_camel

from ocelescope_module_ocean.domain import classes, flows, quantities, taxonomy
from ocelescope_module_ocean.services import editing

type Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class ApiModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        validate_by_name=True,
        validate_by_alias=True,
        serialize_by_alias=True,
        from_attributes=True,
    )


class TaxonomyNode(ApiModel):
    """A class by its path, and its subclasses."""

    path: str
    label: str
    children: tuple["TaxonomyNode", ...]

    @classmethod
    def from_domain(cls, node: taxonomy.TaxonomyNode, prefix: str = "") -> Self:
        path = prefix + node.key
        return cls(
            path=path,
            label=node.label,
            children=tuple(
                cls.from_domain(child, path + taxonomy.SEPARATOR) for child in node.children
            ),
        )


class Taxonomies(ApiModel):
    """The classes of events and objects, and the types of flows. Objects of the
    class `resource` and its subclasses can be origins."""

    events: tuple[TaxonomyNode, ...]
    objects: tuple[TaxonomyNode, ...]
    flows: tuple[TaxonomyNode, ...]
    resource: str


class Unit(ApiModel):
    """`symbol` is what logs store, and `label` how it is written for readers."""

    symbol: str
    label: str


class Classes(ApiModel):
    """The path of the class by activity and by object type, for those with one."""

    events: dict[str, str]
    objects: dict[str, str]


class ClassChanges(ApiModel):
    """New classes by activity and by object type; null takes a class away. What
    is not named keeps its class."""

    events: dict[str, str | None] = {}
    objects: dict[str, str | None] = {}

    def to_domain(self) -> classes.ClassChanges:
        return classes.ClassChanges(events=self.events, objects=self.objects)


class FlowDefinition(ApiModel):
    name: Text
    type: Text
    unit: Text

    def to_domain(self) -> flows.Flow:
        return flows.Flow(self.name, self.type, self.unit)


class FlowChange(ApiModel):
    """A new definition of the flow `name`. Its quantities stay as they are, also
    if the unit changes."""

    name: str
    flow: FlowDefinition

    def to_domain(self) -> flows.FlowChange:
        return flows.FlowChange(self.name, self.flow.to_domain())


class AttributeSource(ApiModel):
    """An attribute of an activity's events read as amounts of a flow. The origin is
    a related object
    of `resourceType`, else any related process resource, else a dummy object."""

    activity: str
    attribute: str
    flow: Text
    direction: flows.Direction
    resource_type: str | None = None

    def to_domain(self) -> flows.AttributeSource:
        return flows.AttributeSource(
            self.activity, self.attribute, self.flow, self.direction, self.resource_type
        )


class CsvSource(ApiModel):
    """A file with the fields event, flow, quantity and optionally object; or with
    object, flow, start, end and quantity. `columns` gives the column of every
    field; without it, columns have the names of their fields. `flowNames` gives
    the names that flows in the file get; others keep theirs. Negative quantities
    are consumed.
    Every object has to be a process resource.

    `unlinked` is what to do with an object its event is not related to: relate
    them, or use a dummy object. `inferOrigin` takes the event's only related
    process resource where a row has no object."""

    content: str
    unlinked: flows.UnlinkedOrigin = "link"
    infer_origin: bool = True
    columns: dict[flows.CsvField, str] | None = None
    flow_names: dict[str, Text] = {}

    def to_domain(self) -> flows.CsvSource:
        return flows.CsvSource(
            self.content, self.unlinked, self.infer_origin, self.columns, self.flow_names
        )


class CsvContent(ApiModel):
    content: str


class CsvFlowColumn(CsvContent):
    """A CSV file, and its column with the names of flows."""

    column: str


class CsvPreview(ApiModel):
    """The columns of a CSV file, and the values of its first rows."""

    columns: tuple[str, ...]
    rows: tuple[tuple[str, ...], ...]


class CsvFlow(ApiModel):
    """The name of a flow in a CSV file, and how many rows have it."""

    name: str
    rows: int


class FlowAddition(ApiModel):
    """Where new quantities come from. `flows` defines the new flows."""

    flows: tuple[FlowDefinition, ...] = ()
    csv: CsvSource | None = None
    attributes: tuple[AttributeSource, ...] = ()

    def to_domain(self) -> editing.FlowAddition:
        return editing.FlowAddition(
            flows=tuple(flow.to_domain() for flow in self.flows),
            csv=self.csv.to_domain() if self.csv else None,
            attributes=tuple(source.to_domain() for source in self.attributes),
        )


class DeriveSocelRequest(ApiModel):
    name: Text
    classes: ClassChanges = ClassChanges()
    added: FlowAddition


class EditSocelRequest(ApiModel):
    """Classes come first, then removals, changes and additions of flows. All are
    made, or none."""

    classes: ClassChanges = ClassChanges()
    removed: tuple[str, ...] = ()
    changed: tuple[FlowChange, ...] = ()
    added: FlowAddition = FlowAddition()

    def to_domain(self) -> editing.SocelEdits:
        return editing.SocelEdits(
            classes=self.classes.to_domain(),
            removed=self.removed,
            changed=tuple(change.to_domain() for change in self.changed),
            added=self.added.to_domain(),
        )


class SavedFlow(FlowDefinition):
    """A flow of an sOCEL, with how many quantities are stored for it, and the
    activities whose events have them."""

    quantities: int
    activities: tuple[str, ...]


class Socel(ApiModel):
    """What an sOCEL adds to its OCEL, apart from the quantities themselves."""

    classes: Classes
    flows: tuple[SavedFlow, ...]


class RowExample(ApiModel):
    """A row with an issue: its number in the CSV file if it is from there, and what
    it has. Quantities and times are as they were written."""

    row: int | None
    values: dict[flows.CsvField, str]


class RowIssue(ApiModel):
    """`objectType` is that of the objects that are no process resources."""

    kind: flows.RowIssueKind
    rows: int
    examples: tuple[RowExample, ...]
    object_type: str | None


class StagedOrigin(ApiModel):
    """How many quantities of a flow have their origin at objects of a type, or at
    dummy objects if it is null."""

    flow: str
    object_type: str | None
    quantities: int


class CsvFacts(ApiModel):
    """What a CSV file holds: how many rows name a resource their event is not
    related to, how many rows of events name no object, and the origins of its
    quantities."""

    form: flows.CsvForm
    unlinked: int
    without_object: int
    origins: tuple[StagedOrigin, ...]


class CheckResult(ApiModel):
    """What edits would add to a log, and what keeps rows from being added."""

    rows: int
    issues: tuple[RowIssue, ...]
    origins: tuple[StagedOrigin, ...]
    csv: CsvFacts | None


class FlowTotals(ApiModel):
    """A flow's quantities in the log as it is filtered: how many, the sum of those
    consumed (negative) and produced, and how much of both, without sign, is at
    dummy objects."""

    flow: FlowDefinition
    quantities: int
    consumed: float
    produced: float
    at_dummies: float


class Cell(ApiModel):
    """The quantities of the events of an activity at objects of a type."""

    activity: str
    object_type: str
    is_interval: bool
    is_dummy: bool
    quantities: int
    consumed: float
    produced: float


class Period(ApiModel):
    """What a series consumed (negative) and produced in the period from `start`.
    A series of null holds all those that are not among the largest."""

    start: datetime
    series: str | None
    consumed: float
    produced: float


class TimeSeries(ApiModel):
    """The periods from the first to the last quantity, by their starts, also those
    without any; and what the series consumed and produced in them."""

    unit: quantities.TimeUnit
    every: int
    starts: tuple[datetime, ...]
    periods: tuple[Period, ...]


class QuantityRow(ApiModel):
    event: str
    activity: str
    time: datetime
    object: str
    object_type: str
    is_dummy: bool
    quantity: float


class RowPage(ApiModel):
    rows: tuple[QuantityRow, ...]
    total: int


class CreatedLog(ApiModel):
    ocel_id: str

"""The sOCEL format: an OCEL with flows and classes.

`flows` defines each flow; `flow_quantities` holds q: E x O x F -> R, one row per
event, origin object and flow. A combination without a row has the quantity 0.

`event_classes` and `object_classes` hold the class of each activity and object
type; one without a row has none. A log without classes can lack these tables, as
files do not store empty ones.
"""

from ocelescope import OCEL, Extension
from ocelescope.ocel.constants.pm4py import (
    ACTIVITY_COL,
    E2O_QUALIFIER,
    EID_COL,
    OID_COL,
    OTYPE_COL,
)

from ocelescope_module_ocean.domain.classes import Classes
from ocelescope_module_ocean.domain.flows import Flow

FLOWS_TABLE = "flows"
QUANTITIES_TABLE = "flow_quantities"
EVENT_CLASSES_TABLE = "event_classes"
OBJECT_CLASSES_TABLE = "object_classes"

FLOW_COL = "socel:flow"
TYPE_COL = "socel:flow_type"
UNIT_COL = "socel:unit"
QUANTITY_COL = "socel:quantity"
CLASS_COL = "socel:class"

# How the objects, events and relations that the module generates are named.
DUMMY_TYPE = "Dummy Object"
DUMMY_LINK = "dummy origin"
INTERVAL_LINK = "measured object"
ORIGIN_LINK = "origin"
INTERVAL_PREFIX = "e_iv_"
INTERVAL_ATTRIBUTES = ("start_time", "end_time")
# SQL: whether the event "ocel:eid" is the dummy event of an interval.
IS_INTERVAL = (
    f'(starts_with("{EID_COL}", \'{INTERVAL_PREFIX}\') AND "{EID_COL}" IN '
    f'(SELECT "{EID_COL}" FROM e2o WHERE "{E2O_QUALIFIER}" = \'{INTERVAL_LINK}\'))'
)


class SOCEL(OCEL):
    """An OCEL whose events consume and produce flows at objects."""

    extension = Extension(
        name="socel",
        label="sOCEL",
        tables={
            FLOWS_TABLE: [(FLOW_COL, "VARCHAR"), (TYPE_COL, "VARCHAR"), (UNIT_COL, "VARCHAR")],
            QUANTITIES_TABLE: [
                (EID_COL, "VARCHAR"),
                (OID_COL, "VARCHAR"),
                (FLOW_COL, "VARCHAR"),
                (QUANTITY_COL, "DOUBLE"),
            ],
            EVENT_CLASSES_TABLE: [(ACTIVITY_COL, "VARCHAR"), (CLASS_COL, "VARCHAR")],
            OBJECT_CLASSES_TABLE: [(OTYPE_COL, "VARCHAR"), (CLASS_COL, "VARCHAR")],
        },
        optional=(EVENT_CLASSES_TABLE, OBJECT_CLASSES_TABLE),
    )

    def validate(self) -> None:
        """Raise unless the tables define flows, a function E x O x F -> R, and at most
        one class of the taxonomy per activity and object type.

        Whether events and objects exist is not checked: the host's filters remove
        them from a log but leave the rows of extensions, and a filtered sOCEL is
        still one.
        """
        super().validate()
        self._validate_flows()
        self._validate_quantities()
        self.classes()

    def flows(self) -> tuple[Flow, ...]:
        """The defined flows, by name."""
        rows = self.sql(
            f'SELECT "{FLOW_COL}", "{TYPE_COL}", "{UNIT_COL}" FROM {FLOWS_TABLE} ORDER BY 1'
        ).fetchall()
        return tuple(Flow(*row) for row in rows)

    def quantity_counts(self) -> dict[str, int]:
        """How many quantities are stored, by the name of their flow; a flow without
        any is left out. A filter of the host does not change them."""
        return dict(
            self.sql(f'SELECT "{FLOW_COL}", count(*) FROM {QUANTITIES_TABLE} GROUP BY 1').fetchall()
        )

    def flow_activities(self) -> dict[str, list[str]]:
        """The activities whose events have quantities, by the name of the flow."""
        return dict(
            self.sql(
                f"""SELECT "{FLOW_COL}", list(DISTINCT "{ACTIVITY_COL}" ORDER BY "{ACTIVITY_COL}")
                FROM {QUANTITIES_TABLE} JOIN events USING ("{EID_COL}") GROUP BY 1"""
            ).fetchall()
        )

    def classes(self) -> Classes:
        """The classes of the activities and object types."""
        return Classes(
            events=self._classes(EVENT_CLASSES_TABLE, ACTIVITY_COL),
            objects=self._classes(OBJECT_CLASSES_TABLE, OTYPE_COL),
        )

    def _classes(self, table: str, column: str) -> dict[str, str]:
        exists = self.sql(
            "SELECT 1 FROM duckdb_tables() WHERE database_name = current_database() "
            "AND schema_name = current_schema() AND table_name = ?",
            [table],
        ).fetchone()
        if exists is None:
            return {}
        rows = self.sql(f'SELECT "{column}", "{CLASS_COL}" FROM {table} ORDER BY 1').fetchall()
        classes = dict(rows)
        if None in classes or len(classes) != len(rows):
            raise ValueError(f"{table} does not name every type exactly once")
        return classes

    def _validate_flows(self) -> None:
        names: set[str] = set()
        for flow in self.flows():
            if flow.name in names:
                raise ValueError(f"the flow {flow.name!r} is defined more than once")
            names.add(flow.name)

    def _validate_quantities(self) -> None:
        if self._any(f'"{EID_COL}" IS NULL OR "{OID_COL}" IS NULL'):
            raise ValueError("a quantity has no event or no object")
        if self._any(f'"{FLOW_COL}" IS NULL OR "{FLOW_COL}" NOT IN (FROM flow_names)'):
            raise ValueError("a quantity's flow is not defined")
        if self._any(f'NOT coalesce(isfinite(TRY_CAST("{QUANTITY_COL}" AS DOUBLE)), false)'):
            raise ValueError("a quantity is not a finite number")
        duplicate = self.sql(
            f"SELECT 1 FROM {QUANTITIES_TABLE} "
            f'GROUP BY "{EID_COL}", "{OID_COL}", "{FLOW_COL}" HAVING count(*) > 1 LIMIT 1'
        ).fetchone()
        if duplicate:
            raise ValueError("an event, object and flow have more than one quantity")

    def _any(self, condition: str) -> bool:
        query = (
            f'WITH flow_names AS (SELECT "{FLOW_COL}" FROM {FLOWS_TABLE}) '
            f"SELECT 1 FROM {QUANTITIES_TABLE} WHERE {condition} LIMIT 1"
        )
        return self.sql(query).fetchone() is not None

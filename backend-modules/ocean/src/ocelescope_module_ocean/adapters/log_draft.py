"""Copies of session logs to edit, and how they are saved."""

from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from copy import deepcopy
from dataclasses import replace
from threading import Lock
from typing import Any
from uuid import uuid4

from ocelescope import OCEL, OCELExtensionError
from ocelescope.ocel.constants.pm4py import (
    ACTIVITY_COL,
    E2O_QUALIFIER,
    EID_COL,
    OID_COL,
    OTYPE_COL,
    TIMESTAMP_COL,
)
from ocelescope.util.sql import ident, in_list, literal, utc_timestamp
from ocelescope_backend.app.internal.exceptions import NotFound
from ocelescope_backend.app.internal.session import Session
from ocelescope_backend.app.sse_manager import InvalidationRequest, sse_manager

from ocelescope_module_ocean.adapters.csv_file import CSV_TABLE, load_csv
from ocelescope_module_ocean.adapters.extension import (
    EVENT_CLASSES_TABLE,
    FLOW_COL,
    FLOWS_TABLE,
    OBJECT_CLASSES_TABLE,
    QUANTITIES_TABLE,
    QUANTITY_COL,
    SOCEL,
    TYPE_COL,
    UNIT_COL,
)
from ocelescope_module_ocean.domain.classes import Classes
from ocelescope_module_ocean.domain.errors import (
    DummyNameError,
    InvalidAttributeError,
    InvalidCsvError,
    InvalidLogError,
    LogNotFoundError,
)
from ocelescope_module_ocean.domain.flows import (
    AttributeSource,
    CsvFacts,
    CsvField,
    CsvSource,
    Flow,
    FlowChange,
    RowExample,
    RowIssue,
    StagedOrigin,
    StagedQuantities,
)
from ocelescope_module_ocean.services.editing import LogTypes

# Where the classes of types are, what the types are called, and what has them.
_CLASSES = (
    (EVENT_CLASSES_TABLE, ACTIVITY_COL, "events"),
    (OBJECT_CLASSES_TABLE, OTYPE_COL, "objects"),
)

# How generated objects, events and relations are named.
DUMMY_TYPE = "Dummy Object"
DUMMY_LINK = "dummy origin"
INTERVAL_LINK = "measured object"
ORIGIN_LINK = "origin"
INTERVAL_PREFIX = "e_iv_"
INTERVAL_ATTRIBUTES = ("start_time", "end_time")
# The dummy events of intervals, among all events.
_IS_INTERVAL = (
    f'starts_with("{EID_COL}", \'{INTERVAL_PREFIX}\') AND "{EID_COL}" IN '
    f'(SELECT "{EID_COL}" FROM e2o WHERE "{E2O_QUALIFIER}" = \'{INTERVAL_LINK}\')'
)

_STAGED = "staged_quantities"
_STORED = f'"{EID_COL}", "{OID_COL}", "{FLOW_COL}", "{QUANTITY_COL}"'

# Edits replace a log by a changed copy: one at a time, so none is lost.
_replacing = Lock()


@contextmanager
def copy_of(source: OCEL, session: Session, ocel_id: str) -> Iterator["SessionLogDraft"]:
    """A draft of a log as it is open, e.g. of its filtered view."""
    log = deepcopy(source)
    try:
        yield SessionLogDraft(log, session, ocel_id)
    finally:
        log.close()


@contextmanager
def edit_original(session: Session, ocel_id: str) -> Iterator["SessionLogDraft"]:
    """A draft of the complete log, to be saved in its place."""
    with _replacing:
        try:
            source = session.get_ocel(ocel_id, use_original=True)
        except NotFound as error:
            raise LogNotFoundError(ocel_id) from error
        with source, copy_of(source, session, ocel_id) as draft:
            yield draft


class SessionLogDraft:
    """A LogDraft over an in-memory copy of a session's log."""

    def __init__(self, log: OCEL, session: Session, ocel_id: str) -> None:
        self._log = log
        self._con = log.con
        self._session = session
        self._ocel_id = ocel_id
        self._csv: CsvFacts | None = None
        self._is_socel = self._prepare()

    @property
    def is_socel(self) -> bool:
        return self._is_socel

    def types(self) -> LogTypes:
        return LogTypes(
            activities=self._distinct("events", ACTIVITY_COL),
            object_types=self._distinct("objects", OTYPE_COL),
        )

    def linked_types(self, activity: str) -> frozenset[str]:
        rows = self._con.execute(
            f"""SELECT DISTINCT o."{OTYPE_COL}" FROM e2o r
            JOIN events e USING ("{EID_COL}") JOIN objects o USING ("{OID_COL}")
            WHERE e."{ACTIVITY_COL}" = ?""",
            [activity],
        ).fetchall()
        return frozenset(name for (name,) in rows)

    def classes(self) -> Classes:
        return SOCEL(self._con.cursor()).classes()

    def set_classes(self, classes: Classes) -> None:
        for (table, _, _), by_type in zip(_CLASSES, (classes.events, classes.objects), strict=True):
            self._con.execute(f"DELETE FROM {table}")
            for name, path in by_type.items():
                self._con.execute(f"INSERT INTO {table} VALUES (?, ?)", [name, path])

    def flows(self) -> tuple[Flow, ...]:
        return SOCEL(self._con.cursor()).flows()

    def remove_flows(self, names: Sequence[str]) -> None:
        removed = in_list(f'"{FLOW_COL}"', list(names))
        self._con.execute(
            f"""CREATE OR REPLACE TEMP TABLE removed AS
            SELECT DISTINCT "{EID_COL}", "{OID_COL}" FROM {QUANTITIES_TABLE} WHERE {removed}"""
        )
        for table in (QUANTITIES_TABLE, FLOWS_TABLE):
            self._con.execute(f"DELETE FROM {table} WHERE {removed}")
        self._remove_unused_dummies()
        self._remove_unused_classes()

    def change_flows(self, changes: Sequence[FlowChange]) -> None:
        self._con.execute(
            "CREATE OR REPLACE TEMP TABLE changes "
            "(old VARCHAR, name VARCHAR, type VARCHAR, unit VARCHAR)"
        )
        for change in changes:
            flow = change.flow
            self._con.execute(
                "INSERT INTO changes VALUES (?, ?, ?, ?)",
                [change.name, flow.name, flow.type, flow.unit],
            )
        self._con.execute(
            f"""UPDATE {QUANTITIES_TABLE} SET "{FLOW_COL}" = c.name
            FROM changes c WHERE "{FLOW_COL}" = c.old"""
        )
        self._con.execute(
            f"""UPDATE {FLOWS_TABLE} SET "{FLOW_COL}" = c.name, "{TYPE_COL}" = c.type,
            "{UNIT_COL}" = c.unit FROM changes c WHERE "{FLOW_COL}" = c.old"""
        )

    def stage_csv(self, source: CsvSource, resource_types: Sequence[str]) -> None:
        if load_csv(self._con, source) == "event":
            facts = self._event_facts(resource_types)
            self._stage_event_rows(source, resource_types)
        else:
            facts = CsvFacts("interval")
            self._stage_interval_rows()
        self._csv = replace(facts, origins=self._origins("number IS NOT NULL"))

    def stage_attribute(self, source: AttributeSource, resource_types: Sequence[str]) -> None:
        self._check_attribute(source.attribute)
        attribute = f"TRY_CAST(CAST(e.{ident(source.attribute)} AS VARCHAR) AS DOUBLE)"
        amounts = (
            f'FROM events e WHERE e."{ACTIVITY_COL}" = {literal(source.activity)} '
            f"AND e.{ident(source.attribute)} IS NOT NULL"
        )
        if not self._exists(f"SELECT 1 {amounts}"):
            raise InvalidAttributeError(
                f"Events of type {source.activity!r} have no attribute {source.attribute!r}."
            )
        if self._exists(f"SELECT 1 {amounts} AND {attribute} < 0"):
            raise InvalidAttributeError(
                f"The attribute {source.attribute!r} has negative amounts; "
                "their direction is set separately."
            )
        sign = -1 if source.direction == "consumed" else 1
        flow = literal(source.flow)
        preferred = in_list(
            f'o."{OTYPE_COL}"', [source.resource_type] if source.resource_type else []
        )
        self._con.execute(
            f"""INSERT INTO {_STAGED} (event, object, flow, quantity, link, amount)
            WITH origins AS (
                SELECT r."{EID_COL}", r."{OID_COL}" AS origin
                FROM e2o r JOIN objects o USING ("{OID_COL}")
                WHERE {in_list(f'o."{OTYPE_COL}"', list(resource_types))}
                QUALIFY row_number() OVER (
                    PARTITION BY r."{EID_COL}" ORDER BY ({preferred}) DESC, r."{OID_COL}"
                ) = 1
            )
            SELECT e."{EID_COL}", coalesce(origin, {_dummy_name(flow)}),
                   {flow}, {sign} * {attribute},
                   CASE WHEN origin IS NULL THEN '{DUMMY_LINK}' END,
                   CAST(e.{ident(source.attribute)} AS VARCHAR)
            FROM events e LEFT JOIN origins USING ("{EID_COL}")
            WHERE e."{ACTIVITY_COL}" = {literal(source.activity)}
            AND e.{ident(source.attribute)} IS NOT NULL"""
        )

    def staged(self) -> StagedQuantities:
        rows = self._con.execute(f"SELECT count(*) FROM {_STAGED}").fetchall()[0][0]
        flows = self._con.execute(
            f"SELECT DISTINCT flow FROM {_STAGED} WHERE flow IS NOT NULL"
        ).fetchall()
        return StagedQuantities(
            rows=rows,
            flows=frozenset(name for (name,) in flows),
            issues=self._issues(),
            origins=self._origins(),
            csv=self._csv,
        )

    def add_staged(self, flows: Sequence[Flow]) -> None:
        for flow in flows:
            self._con.execute(
                f'INSERT INTO {FLOWS_TABLE} ("{FLOW_COL}", "{TYPE_COL}", "{UNIT_COL}") '
                "VALUES (?, ?, ?)",
                [flow.name, flow.type, flow.unit],
            )
        self._add_interval_events()
        self._add_dummy_objects()
        self._con.execute(
            f"""INSERT INTO e2o ("{EID_COL}", "{OID_COL}", "{E2O_QUALIFIER}")
            SELECT DISTINCT event, object, link FROM {_STAGED} s
            WHERE link IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM e2o r WHERE r."{EID_COL}" = s.event AND r."{OID_COL}" = s.object
            )"""
        )
        self._con.execute(
            f"INSERT INTO {QUANTITIES_TABLE} ({_STORED}) "
            f"SELECT event, object, flow, quantity FROM {_STAGED}"
        )
        self._con.execute(f"DELETE FROM {_STAGED}")

    def has_quantities(self) -> bool:
        return self._exists(f"SELECT 1 FROM {QUANTITIES_TABLE}")

    def save_as(self, name: str) -> str:
        self._validate()
        return self._session.add_ocel(self._log, name)

    def save(self) -> None:
        """Write the draft to a file of its own, then point the host's handle to it.
        Requests that have the old file open keep reading it."""
        self._validate()
        handle = self._session.ocels.get(self._ocel_id)
        if handle is None:
            raise LogNotFoundError(self._ocel_id)
        old = handle.db_path
        new = old.with_name(f"{uuid4()}.duckdb")
        filters = handle.get_filters("ocean")
        try:
            self._log.to_duckdb(new)
            handle.db_path = new
            # Setting filters, even the same ones, makes the host filter the new file.
            handle.set_filters("ocean", filters)
        except Exception:
            handle.db_path = old
            new.unlink(missing_ok=True)
            raise
        old.unlink(missing_ok=True)
        sse_manager.send_safe(self._session.id, InvalidationRequest(routes=["ocels"]))

    def _prepare(self) -> bool:
        """Make sure the draft has the tables of an sOCEL; return whether the log
        had them."""
        # `link` is the qualifier of the E2O relation a row still needs, which also
        # says what else it needs: a dummy object or an interval's dummy event.
        # `number` is that of a row of a CSV file. The last three are as written.
        self._con.execute(
            f"CREATE TEMP TABLE {_STAGED} (number BIGINT, event VARCHAR, object VARCHAR, "
            "flow VARCHAR, quantity DOUBLE, link VARCHAR, "
            "start_time TIMESTAMP, end_time TIMESTAMP, "
            'amount VARCHAR, "start" VARCHAR, "end" VARCHAR)'
        )
        is_socel = self._exists(
            "SELECT 1 FROM duckdb_tables() WHERE database_name = current_database() "
            "AND schema_name = current_schema() AND table_name IN (?, ?)",
            [FLOWS_TABLE, QUANTITIES_TABLE],
        )
        if is_socel:
            self._validate()
        assert SOCEL.extension is not None
        for table, columns in SOCEL.extension.tables.items():
            definition = ", ".join(f"{ident(name)} {kind}" for name, kind in columns)
            self._con.execute(f"CREATE TABLE IF NOT EXISTS {table} ({definition})")
        if is_socel:
            self._normalize()
        return is_socel

    def _normalize(self) -> None:
        """Store quantities as DOUBLE, whatever type the file had, and drop those a
        filter left without their event or object."""
        self._con.execute(f'ALTER TABLE {QUANTITIES_TABLE} ALTER "{QUANTITY_COL}" TYPE DOUBLE')
        self._con.execute(
            f"DELETE FROM {QUANTITIES_TABLE} "
            f'WHERE "{EID_COL}" NOT IN (SELECT "{EID_COL}" FROM events) '
            f'OR "{OID_COL}" NOT IN (SELECT "{OID_COL}" FROM objects)'
        )
        self._remove_unused_classes()

    def _validate(self) -> None:
        try:
            SOCEL.from_ocel(self._log).close()
        except OCELExtensionError as error:
            raise InvalidLogError(str(error)) from error

    def _check_attribute(self, attribute: str) -> None:
        if attribute not in self._event_columns().keys() - {EID_COL, ACTIVITY_COL, TIMESTAMP_COL}:
            raise InvalidAttributeError(f"Events have no attribute {attribute!r}.")

    def _event_columns(self) -> dict[str, str]:
        rows = self._con.execute("DESCRIBE events").fetchall()
        return {name: kind for name, kind, *_ in rows}

    def _stage_event_rows(self, source: CsvSource, resource_types: Sequence[str]) -> None:
        """Rows of events. An object that is unknown or no resource stays as it is, to
        be reported."""
        is_resource = in_list(f'o."{OTYPE_COL}"', list(resource_types))
        self._con.execute(
            f"""INSERT INTO {_STAGED}
                (number, event, object, flow, quantity, link, amount)
            WITH resources AS (
                SELECT r."{EID_COL}" AS event, min(r."{OID_COL}") AS resource
                FROM e2o r JOIN objects o USING ("{OID_COL}")
                WHERE {is_resource}
                GROUP BY ALL HAVING count(DISTINCT r."{OID_COL}") = 1
            ), links AS (
                SELECT DISTINCT "{EID_COL}" AS event, "{OID_COL}" AS object FROM e2o
            ), origins AS (
                SELECT c.*, {_dummy_name("c.flow")} AS dummy, resource, CASE
                    WHEN c.object IS NULL THEN
                        CASE WHEN $infer AND resource IS NOT NULL THEN 'resource' ELSE 'dummy' END
                    WHEN l.event IS NOT NULL OR o."{OID_COL}" IS NULL THEN 'given'
                    ELSE $unlinked
                END AS origin
                FROM {CSV_TABLE} c
                LEFT JOIN events e ON e."{EID_COL}" = c.event
                LEFT JOIN objects o ON o."{OID_COL}" = c.object AND {is_resource}
                LEFT JOIN links l ON l.event = c.event AND l.object = c.object
                LEFT JOIN resources r ON r.event = c.event
            )
            SELECT number, event,
                   CASE origin WHEN 'resource' THEN resource WHEN 'dummy' THEN dummy
                               ELSE object END,
                   flow, TRY_CAST(quantity AS DOUBLE),
                   CASE origin WHEN 'link' THEN '{ORIGIN_LINK}'
                               WHEN 'dummy' THEN '{DUMMY_LINK}' END,
                   quantity
            FROM origins""",
            {"infer": source.infer_origin, "unlinked": source.unlinked},
        )

    def _stage_interval_rows(self) -> None:
        """Rows of intervals, each with the id of its own new event. Numbers continue
        after those the log already has for the same start of the id."""
        for name in INTERVAL_ATTRIBUTES:
            if self._event_columns().get(name, "TIMESTAMP") not in ("TIMESTAMP", "VARCHAR"):
                raise InvalidCsvError(
                    f"Intervals need the event attribute {name!r}, which holds other values."
                )
        pattern = "'^(.*_)([0-9]+)$'"
        self._con.execute(
            f"""INSERT INTO {_STAGED}
                (number, event, object, flow, quantity, link, start_time, end_time,
                 amount, "start", "end")
            WITH used AS (
                SELECT regexp_extract("{EID_COL}", {pattern}, 1) AS prefix,
                       max(TRY_CAST(regexp_extract("{EID_COL}", {pattern}, 2) AS BIGINT)) AS last
                FROM events WHERE starts_with("{EID_COL}", '{INTERVAL_PREFIX}') GROUP BY ALL
            ), prefixed AS (
                SELECT *, '{INTERVAL_PREFIX}' || object || '_' || flow || '_' AS prefix
                FROM {CSV_TABLE}
            )
            SELECT number,
                   prefix || (coalesce(last, 0)
                              + row_number() OVER (PARTITION BY prefix ORDER BY number)),
                   object, flow, TRY_CAST(quantity AS DOUBLE), '{INTERVAL_LINK}',
                   {utc_timestamp('"start"')}, {utc_timestamp('"end"')},
                   quantity, "start", "end"
            FROM prefixed LEFT JOIN used USING (prefix)"""
        )

    def _event_facts(self, resource_types: Sequence[str]) -> CsvFacts:
        is_resource = in_list(f'o."{OTYPE_COL}"', list(resource_types))
        ((unlinked, without_object),) = self._con.execute(
            f"""SELECT
                count(*) FILTER (e."{EID_COL}" IS NOT NULL AND o."{OID_COL}" IS NOT NULL
                    AND NOT EXISTS (SELECT 1 FROM e2o r
                        WHERE r."{EID_COL}" = c.event AND r."{OID_COL}" = c.object)),
                count(*) FILTER (c.object IS NULL)
            FROM {CSV_TABLE} c
            LEFT JOIN events e ON e."{EID_COL}" = c.event
            LEFT JOIN objects o ON o."{OID_COL}" = c.object AND {is_resource}"""
        ).fetchall()
        return CsvFacts("event", unlinked=unlinked, without_object=without_object)

    def _origins(self, condition: str = "true") -> tuple[StagedOrigin, ...]:
        rows = self._con.execute(
            f"""SELECT flow, o."{OTYPE_COL}" AS type, count(*)
            FROM {_STAGED} s
            LEFT JOIN objects o ON o."{OID_COL}" = s.object
                AND coalesce(link <> '{DUMMY_LINK}', true)
            WHERE {condition} AND flow IS NOT NULL AND (type IS NOT NULL OR link = '{DUMMY_LINK}')
            GROUP BY ALL ORDER BY flow, type NULLS LAST"""
        ).fetchall()
        return tuple(StagedOrigin(*row) for row in rows)

    def _issues(self) -> tuple[RowIssue, ...]:
        """The rows that cannot be added, each counted under its first problem."""
        is_resource = in_list(f'"{OTYPE_COL}"', list(self.classes().resource_types))
        rows = self._con.execute(
            f"""WITH all_rows AS (
                SELECT true AS is_new, * FROM {_STAGED}
                UNION ALL BY NAME
                SELECT false AS is_new, "{EID_COL}" AS event, "{OID_COL}" AS object,
                       "{FLOW_COL}" AS flow
                FROM {QUANTITIES_TABLE}
            ), counted AS (
                SELECT *, coalesce(link = '{INTERVAL_LINK}', false) AS is_interval,
                       coalesce(link = '{DUMMY_LINK}', false) AS is_dummy,
                       count(*) OVER (PARTITION BY event, object, flow) AS uses
                FROM all_rows
            ), intervals AS (
                SELECT object, flow, start_time, end_time FROM {_STAGED}
                WHERE link = '{INTERVAL_LINK}'
                UNION ALL {self._saved_intervals()}
            ), repeated AS (
                SELECT * FROM intervals GROUP BY ALL HAVING count(*) > 1
            ), checked AS (
                SELECT c.*, o."{OTYPE_COL}" AS type, CASE
                    WHEN NOT is_interval AND event IS NULL THEN 'missing_event'
                    WHEN NOT is_interval AND event NOT IN (SELECT "{EID_COL}" FROM events)
                        THEN 'unknown_event'
                    WHEN flow IS NULL THEN 'missing_flow'
                    WHEN object IS NULL THEN 'missing_object'
                    WHEN NOT is_dummy AND type IS NULL THEN 'unknown_object'
                    WHEN NOT is_dummy AND object NOT IN (
                        SELECT "{OID_COL}" FROM objects WHERE {is_resource}
                    ) THEN 'not_a_resource'
                    WHEN NOT coalesce(isfinite(quantity), false) THEN 'invalid_quantity'
                    WHEN is_interval AND NOT coalesce(start_time <= end_time, false)
                        THEN 'invalid_interval'
                    WHEN is_interval AND (object, flow, start_time, end_time) IN (
                        SELECT (object, flow, start_time, end_time) FROM repeated
                    ) THEN 'repeated_interval'
                    WHEN uses > 1 THEN 'duplicate_quantity'
                END AS kind
                FROM counted c LEFT JOIN objects o ON o."{OID_COL}" = object
                WHERE is_new
            )
            SELECT kind, CASE WHEN kind = 'not_a_resource' THEN type END AS object_type,
                   count(*),
                   list([number::VARCHAR, CASE WHEN NOT is_interval THEN event END,
                         object, flow, amount, "start", "end"]
                        ORDER BY number NULLS LAST, event)[1:3]
            FROM checked WHERE kind IS NOT NULL GROUP BY ALL ORDER BY kind, object_type"""
        ).fetchall()
        return tuple(
            RowIssue(kind, count, tuple(map(_example, examples)), object_type)
            for kind, object_type, count, examples in rows
        )

    def _saved_intervals(self) -> str:
        """SQL for the intervals the log already has quantities of."""
        if not self._event_columns().keys() >= set(INTERVAL_ATTRIBUTES):
            return f"SELECT object, flow, start_time, end_time FROM {_STAGED} WHERE false"
        start, end = (utc_timestamp(f"CAST({name} AS VARCHAR)") for name in INTERVAL_ATTRIBUTES)
        return (
            f'SELECT "{OID_COL}", "{FLOW_COL}", {start}, {end} '
            f'FROM {QUANTITIES_TABLE} JOIN events USING ("{EID_COL}") WHERE {_IS_INTERVAL}'
        )

    def _add_interval_events(self) -> None:
        intervals = f"FROM {_STAGED} s WHERE link = '{INTERVAL_LINK}'"
        if not self._exists(f"SELECT 1 {intervals}"):
            return
        for name in INTERVAL_ATTRIBUTES:
            self._con.execute(f"ALTER TABLE events ADD COLUMN IF NOT EXISTS {name} TIMESTAMP")
        self._con.execute(
            f"""INSERT INTO events
                ("{EID_COL}", "{ACTIVITY_COL}", "{TIMESTAMP_COL}", start_time, end_time)
            SELECT event, o."{OTYPE_COL}" || ' ' || flow || ' interval',
                   start_time, start_time, end_time
            FROM {_STAGED} s JOIN objects o ON o."{OID_COL}" = s.object
            WHERE link = '{INTERVAL_LINK}'"""
        )

    def _add_dummy_objects(self) -> None:
        conflict = self._con.execute(
            f"""WITH uses AS (
                SELECT object, event FROM {_STAGED} WHERE link = '{DUMMY_LINK}'
                UNION
                SELECT "{OID_COL}", "{EID_COL}" FROM {QUANTITIES_TABLE} WHERE "{OID_COL}" IN
                    (SELECT object FROM {_STAGED} WHERE link = '{DUMMY_LINK}')
            )
            SELECT object FROM uses
            JOIN events e ON e."{EID_COL}" = event
            LEFT JOIN objects o ON o."{OID_COL}" = object
            GROUP BY object
            HAVING count(DISTINCT e."{ACTIVITY_COL}") > 1
                OR bool_or(coalesce(o."{OTYPE_COL}" <> '{DUMMY_TYPE}', false))
            LIMIT 1"""
        ).fetchone()
        if conflict:
            raise DummyNameError(conflict[0])
        self._con.execute(
            f"""INSERT INTO objects ("{OID_COL}", "{OTYPE_COL}")
            SELECT DISTINCT object, '{DUMMY_TYPE}' FROM {_STAGED}
            WHERE link = '{DUMMY_LINK}' AND object NOT IN (SELECT "{OID_COL}" FROM objects)"""
        )

    def _remove_unused_dummies(self) -> None:
        """Of the events and objects in `removed`, drop those this module generated
        and no quantity uses any more, with their relations."""
        dummies = {
            "events": (EID_COL, _IS_INTERVAL),
            "objects": (OID_COL, f"\"{OTYPE_COL}\" = '{DUMMY_TYPE}'"),
        }
        for table, (column, is_dummy) in dummies.items():
            unused = (
                f'SELECT "{column}" FROM {table} WHERE {is_dummy} '
                f'AND "{column}" IN (SELECT "{column}" FROM removed) '
                f'AND "{column}" NOT IN (SELECT "{column}" FROM {QUANTITIES_TABLE})'
            )
            self._con.execute(f"CREATE OR REPLACE TEMP TABLE unused AS {unused}")
            for target in ("e2o", table):
                self._con.execute(
                    f'DELETE FROM {target} WHERE "{column}" IN (SELECT "{column}" FROM unused)'
                )

    def _remove_unused_classes(self) -> None:
        for table, column, named in _CLASSES:
            self._con.execute(
                f'DELETE FROM {table} WHERE "{column}" NOT IN (SELECT "{column}" FROM {named})'
            )

    def _distinct(self, table: str, column: str) -> frozenset[str]:
        rows = self._con.execute(f'SELECT DISTINCT "{column}" FROM {table}').fetchall()
        return frozenset(name for (name,) in rows)

    def _exists(self, query: str, params: list[Any] | None = None) -> bool:
        return self._con.execute(f"{query} LIMIT 1", params or []).fetchone() is not None


def _example(row: Sequence[str | None]) -> RowExample:
    number, *values = row
    fields: tuple[CsvField, ...] = ("event", "object", "flow", "quantity", "start", "end")
    return RowExample(
        row=None if number is None else int(number),
        values={
            field: value for field, value in zip(fields, values, strict=True) if value is not None
        },
    )


def _dummy_name(flow: str) -> str:
    """SQL for the id of the dummy object of the activity of event `e` and a flow.
    OCEL's own names of types without spaces (`event_map_type`) are not imported by
    the host, so spaces are removed from the activity."""
    return f"replace(e.\"{ACTIVITY_COL}\", ' ', '') || '.' || {flow}"

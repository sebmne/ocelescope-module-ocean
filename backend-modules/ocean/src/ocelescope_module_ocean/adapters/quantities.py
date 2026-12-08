"""Sums of an sOCEL's quantities, read with DuckDB.

Only quantities whose event and object the log still has are counted: the host's
filters remove events and objects, but keep the rows of extensions.
"""

from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from ocelescope.ocel.constants.pm4py import ACTIVITY_COL, EID_COL, OID_COL, OTYPE_COL
from ocelescope.util.sql import utc_timestamp

from ocelescope_module_ocean.adapters.extension import (
    DUMMY_TYPE,
    FLOW_COL,
    INTERVAL_ATTRIBUTES,
    IS_INTERVAL,
    QUANTITIES_TABLE,
    QUANTITY_COL,
    SOCEL,
)
from ocelescope_module_ocean.domain.errors import FlowNotFoundError, TooManyPeriodsError
from ocelescope_module_ocean.domain.quantities import (
    Cell,
    FlowTotals,
    Period,
    QuantityRow,
    RowPage,
    Scope,
    SeriesKey,
    TimeSeries,
    TimeUnit,
)

TIMESTAMP_COL = "ocel:timestamp"

# At most this many periods: the automatic unit is chosen to stay below it.
MAX_PERIODS = 1000
AUTO_PERIODS = 120
# The largest series of a chart; the others are summed into one.
MAX_SERIES = 10

_UNIT_DAYS: dict[TimeUnit, float] = {
    "hour": 1 / 24,
    "day": 1,
    "week": 7,
    "month": 30.4,
    "year": 365.25,
}
_SERIES_COLUMNS: dict[SeriesKey, str] = {
    "activity": "activity",
    "object_type": "object_type",
    "object": "object",
}


@dataclass(frozen=True)
class _Query:
    """A CTE `q` of the scoped quantities, and what to bind to it."""

    sql: str
    params: list[Any]


class Quantities:
    """The quantities of an sOCEL as it is filtered."""

    def __init__(self, socel: SOCEL) -> None:
        self._socel = socel
        self._flows = {flow.name: flow for flow in socel.flows()}

    def flow_totals(self) -> tuple[FlowTotals, ...]:
        """Every flow, also one whose quantities are all filtered out."""
        query = self._scoped(None)
        rows = self._socel.sql(
            f"""{query.sql}
            SELECT flow, count(*), coalesce(sum(quantity) FILTER (quantity < 0), 0),
                   coalesce(sum(quantity) FILTER (quantity > 0), 0),
                   coalesce(sum(abs(quantity)) FILTER (is_dummy), 0)
            FROM q GROUP BY flow""",
            query.params,
        ).fetchall()
        totals: dict[str, tuple[int, float, float, float]] = {
            name: (count, consumed, produced, at_dummies)
            for name, count, consumed, produced, at_dummies in rows
        }
        return tuple(
            FlowTotals(flow, *totals.get(name, (0, 0.0, 0.0, 0.0)))
            for name, flow in self._flows.items()
        )

    def cells(self, scope: Scope) -> tuple[Cell, ...]:
        """The scope's quantities by activity and object type."""
        query = self._scoped(scope)
        rows = self._socel.sql(
            f"""{query.sql}
            SELECT activity, object_type, bool_or(is_interval), bool_or(is_dummy), count(*),
                   coalesce(sum(quantity) FILTER (quantity < 0), 0),
                   coalesce(sum(quantity) FILTER (quantity > 0), 0)
            FROM q GROUP BY activity, object_type ORDER BY activity, object_type""",
            query.params,
        ).fetchall()
        return tuple(Cell(*row) for row in rows)

    def time_series(
        self, scope: Scope, by: SeriesKey, unit: TimeUnit | None = None, every: int = 1
    ) -> TimeSeries:
        """The scope's quantities per period, by the largest series. An interval's
        quantity is spread evenly over the time it lasts."""
        query = self._scoped(scope)
        span = self._socel.sql(
            # An interval lasts until just before its end, which can start the next period.
            f"""{query.sql} SELECT min(start_time), max(CASE WHEN end_time > start_time
                THEN end_time - INTERVAL 1 MICROSECOND ELSE start_time END) FROM q""",
            query.params,
        ).fetchone()
        first, last = span if span else (None, None)
        if first is None or last is None:
            return TimeSeries(unit or "day", every, (), ())
        if unit is None:
            unit, every = _auto_unit(last - first), 1
        if (last - first) / timedelta(days=_UNIT_DAYS[unit] * every) > MAX_PERIODS:
            raise TooManyPeriodsError(MAX_PERIODS)

        width = f"{every} {unit}"
        starts = self._socel.sql(
            "SELECT unnest(range(time_bucket(CAST(? AS INTERVAL), ?::TIMESTAMP), "
            "?::TIMESTAMP + INTERVAL 1 MICROSECOND, CAST(? AS INTERVAL)))",
            [width, first, last, width],
        ).fetchall()
        key = _SERIES_COLUMNS[by]
        rows = self._socel.sql(
            f"""{query.sql},
            width AS (SELECT CAST(? AS INTERVAL) AS width),
            pieces AS (
                SELECT {key} AS series, time_bucket(width, start_time) AS period,
                       quantity AS amount
                FROM q, width WHERE end_time <= start_time
                UNION ALL
                SELECT series, period,
                       quantity * (epoch(least(period + width, end_time))
                                   - epoch(greatest(period, start_time)))
                       / (epoch(end_time) - epoch(start_time))
                FROM (
                    SELECT {key} AS series, quantity, start_time, end_time, width,
                           unnest(range(time_bucket(width, start_time), end_time, width))
                               AS period
                    FROM q, width WHERE end_time > start_time
                )
            ),
            largest AS (
                SELECT series FROM pieces GROUP BY series
                ORDER BY sum(abs(amount)) DESC, series LIMIT {MAX_SERIES}
            )
            SELECT period,
                   CASE WHEN series IN (FROM largest) THEN series END AS shown,
                   coalesce(sum(amount) FILTER (amount < 0), 0),
                   coalesce(sum(amount) FILTER (amount > 0), 0)
            FROM pieces GROUP BY period, shown ORDER BY period, shown NULLS LAST""",
            [*query.params, width],
        ).fetchall()
        return TimeSeries(
            unit, every, tuple(start for (start,) in starts), tuple(Period(*row) for row in rows)
        )

    def rows(self, scope: Scope, page: int, page_size: int) -> RowPage:
        """The scope's quantities in the order of their events' time."""
        query = self._scoped(scope)
        (total,) = self._socel.sql(
            f"{query.sql} SELECT count(*) FROM q", query.params
        ).fetchone() or (0,)
        rows = self._socel.sql(
            f"""{query.sql}
            SELECT event, activity, time, object, object_type, is_dummy, quantity
            FROM q ORDER BY time, event, object LIMIT ? OFFSET ?""",
            [*query.params, page_size, (page - 1) * page_size],
        ).fetchall()
        return RowPage(tuple(QuantityRow(*row) for row in rows), total)

    def _scoped(self, scope: Scope | None) -> _Query:
        """The quantities of the scope, or of all flows, with what they need."""
        conditions: list[str] = []
        params: list[Any] = []
        if scope is not None:
            if scope.flow not in self._flows:
                raise FlowNotFoundError(scope.flow)
            for column, value in (
                ("flow", scope.flow),
                ("activity", scope.activity),
                ("object_type", scope.object_type),
                ("object", scope.object),
            ):
                if value is not None:
                    conditions.append(f"{column} = ?")
                    params.append(value)
            if scope.start is not None:
                conditions.append("greatest(end_time, start_time + INTERVAL 1 MICROSECOND) > ?")
                params.append(scope.start)
            if scope.end is not None:
                conditions.append("start_time < ?")
                params.append(scope.end)
        where = " AND ".join(conditions) or "true"
        start, end = self._interval_times()
        return _Query(
            f"""WITH all_quantities AS (
                SELECT q."{EID_COL}" AS event, q."{OID_COL}" AS object,
                       q."{FLOW_COL}" AS flow, q."{QUANTITY_COL}"::DOUBLE AS quantity,
                       e."{ACTIVITY_COL}" AS activity, e."{TIMESTAMP_COL}" AS time,
                       o."{OTYPE_COL}" AS object_type,
                       o."{OTYPE_COL}" = '{DUMMY_TYPE}' AS is_dummy,
                       e."{EID_COL}" IN (SELECT "{EID_COL}" FROM events WHERE {IS_INTERVAL})
                           AS is_interval,
                       {start} AS interval_start, {end} AS interval_end
                FROM {QUANTITIES_TABLE} q
                JOIN events e ON e."{EID_COL}" = q."{EID_COL}"
                JOIN objects o ON o."{OID_COL}" = q."{OID_COL}"
            ), timed AS (
                SELECT *,
                       CASE WHEN is_interval THEN coalesce(interval_start, time)
                            ELSE time END AS start_time,
                       CASE WHEN is_interval THEN coalesce(interval_end, time)
                            ELSE time END AS end_time
                FROM all_quantities
            ), q AS (SELECT * FROM timed WHERE {where})""",
            params,
        )

    def _interval_times(self) -> tuple[str, str]:
        """SQL for the start and end of an interval's event, if events have them."""
        columns = {name for (name, *_) in self._socel.sql("DESCRIBE events").fetchall()}
        if not columns >= set(INTERVAL_ATTRIBUTES):
            return "NULL::TIMESTAMP", "NULL::TIMESTAMP"
        start, end = (utc_timestamp(f'CAST(e."{name}" AS VARCHAR)') for name in INTERVAL_ATTRIBUTES)
        return start, end


def _auto_unit(span: timedelta) -> TimeUnit:
    """The shortest unit that splits the time into at most `AUTO_PERIODS` periods."""
    days = span / timedelta(days=1)
    for unit, length in _UNIT_DAYS.items():
        if days / length <= AUTO_PERIODS:
            return unit
    return "year"

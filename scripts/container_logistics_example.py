"""Creates the example that shows how flows are configured: the log "Container
Logistics" with sustainability data in its event attributes, and a CSV file in each
of the two forms.

THE SUSTAINABILITY DATA IS SYNTHETIC. Nothing was measured: the amounts are rough
assumptions, written below, with some variation. Events, objects, relations and
times are those of the original log (https://zenodo.org/records/18373888).

The attributes and both files hold different flows, so all can be added to one log
without counting anything twice. A value depends only on its event or interval, so
every run creates the same ones.

Run in the repository root: uv run python scripts/container_logistics_example.py
"""

import csv
import hashlib
import shutil
import tempfile
from datetime import datetime, timedelta
from pathlib import Path

import duckdb
from ocelescope import OCEL

DATA = Path(__file__).resolve().parent.parent / "data"
SOURCE = DATA / "event_logs" / "container_logistics.db"
LOG = DATA / "event_logs" / "container_logistics_sustainability.db"
EVENTS_CSV = DATA / "flow_records" / "container_logistics_events.csv"
INTERVALS_CSV = DATA / "flow_records" / "container_logistics_intervals.csv"

RESOURCES = ("Forklift", "Truck", "Vehicle")
SAMPLES = 20

# Assumptions.
TRIP_KM = 15
DIESEL_L_PER_TRIP = (3.5, 5.5)
CO2_KG_PER_L_DIESEL = 2.65
CARDBOARD_KG_PER_UNIT = (0.5, 1.5)
FILM_KG_PER_UNIT = (0.2, 0.4)
FORKLIFT_KWH_PER_MOVE = 0.6
FORKLIFT_STANDBY_KWH_PER_WEEK = 25
TYRE_ABRASION_KG_PER_KM = 0.0009

type Row = tuple[str, str, str, float]


def varied(key: str, low: float, high: float) -> float:
    """A value between the two that is always the same for the key."""
    digest = hashlib.sha256(key.encode()).digest()
    share = int.from_bytes(digest[:8], "big") / 2**64
    return round(low + share * (high - low), 4)


def add_attributes(con: duckdb.DuckDBPyConnection) -> None:
    amounts = [
        ("Drive to Terminal", "diesel_l", DIESEL_L_PER_TRIP),
        ("Collect Goods", "cardboard_kg", CARDBOARD_KG_PER_UNIT),
        ("Load Truck", "stretch_film_kg", FILM_KG_PER_UNIT),
    ]
    for activity, attribute, (low, high) in amounts:
        events = con.execute(
            'SELECT "ocel:eid" FROM events WHERE "ocel:activity" = ?', [activity]
        ).fetchall()
        values = [(event, varied(f"{attribute}:{event}", low, high)) for (event,) in events]
        con.execute("CREATE OR REPLACE TEMP TABLE amounts (event VARCHAR, amount DOUBLE)")
        con.executemany("INSERT INTO amounts VALUES (?, ?)", values)
        con.execute(f"ALTER TABLE events ADD COLUMN {attribute} DOUBLE")
        con.execute(f'UPDATE events SET {attribute} = amount FROM amounts WHERE "ocel:eid" = event')
    con.execute("ALTER TABLE events ADD COLUMN co2_kg DOUBLE")
    con.execute(f"UPDATE events SET co2_kg = round(diesel_l * {CO2_KG_PER_L_DIESEL}, 4)")


def create_log(target: Path) -> None:
    """Copy the original log with the attributes added."""
    with tempfile.TemporaryDirectory() as folder:
        copy = Path(folder) / "copy.db"
        shutil.copyfile(SOURCE, copy)
        with OCEL.read_duckdb(copy) as log:
            add_attributes(log.con)
            # They are empty, but make the host show the log as a QEL.
            for table in ("quantities", "quantity_operations", "quantity_item_properties"):
                assert log.con.execute(f"SELECT count(*) FROM {table}").fetchone() == (0,)
                log.con.execute(f"DROP TABLE {table}")
            log.to_duckdb(target)


def spread(rows: list[tuple[str, str]]) -> list[tuple[str, str]]:
    """Some of the rows, spread evenly over all of them."""
    assert len(rows) >= SAMPLES
    return [rows[index * len(rows) // SAMPLES] for index in range(SAMPLES)]


def event_rows(log: OCEL) -> list[Row]:
    """Rows for every way an origin is found, the same number for each."""
    related = f"""
        WITH related AS (
            SELECT DISTINCT e."ocel:eid" AS event, e."ocel:activity" AS activity,
                   e."ocel:timestamp" AS time, o."ocel:oid" AS object, o."ocel:type" AS type
            FROM e2o JOIN events e USING ("ocel:eid") JOIN objects o USING ("ocel:oid")
        ), resources AS (
            SELECT event, count(*) AS resources FROM related WHERE type IN {RESOURCES} GROUP BY 1
        )
    """

    def named(activity: str, object_type: str) -> list[tuple[str, str]]:
        query = (
            f"{related} SELECT event, object FROM related "
            "WHERE activity = ? AND type = ? ORDER BY time, event"
        )
        return spread(log.sql(query, [activity, object_type]).fetchall())

    def unnamed(activity: str, resources: int) -> list[tuple[str, str]]:
        query = f"""{related}
            SELECT e."ocel:eid", '' FROM events e LEFT JOIN resources r ON r.event = e."ocel:eid"
            WHERE e."ocel:activity" = ? AND coalesce(resources, 0) = ?
            ORDER BY e."ocel:timestamp", 1"""
        return spread(log.sql(query, [activity, resources]).fetchall())

    # The truck that drove the weighed container, which is not related to the weighing.
    unlinked = log.sql(f"""{related}
        SELECT w.event, min(t.object) FROM related w
        JOIN related d ON d.object = w.object AND d.activity = 'Drive to Terminal'
        JOIN related t ON t.event = d.event AND t.type = 'Truck'
        WHERE w.activity = 'Weigh' AND w.type = 'Container'
        AND t.object NOT IN (SELECT object FROM related r WHERE r.event = w.event)
        GROUP BY w.event, w.time ORDER BY w.time, w.event""").fetchall()

    # (flow, sign, lowest and highest amount, events with their origin)
    cases = [
        # A named object that is related to the event.
        ("grease", -1, (0.02, 0.08), named("Bring to Loading Bay", "Forklift")),
        # The same, for a flow that is produced.
        ("used_oil", 1, (4, 8), named("Drive to Terminal", "Truck")),
        # A named object that is not related: it is linked, or replaced by a dummy.
        ("coolant", -1, (0.5, 2), spread(unlinked)),
        # No object, and one resource: the truck.
        ("engine_oil", -1, (4, 8), unnamed("Drive to Terminal", 1)),
        # No object, and two resources, a forklift and a vehicle: a dummy.
        ("lashing_straps", -1, (0.2, 0.6), unnamed("Load to Vehicle", 2)),
        # No object, and no resource: a dummy.
        ("stickers", -1, (0.001, 0.003), unnamed("Collect Goods", 0)),
    ]
    return [
        (event, origin, flow, sign * varied(f"{flow}:{event}", *limits))
        for flow, sign, limits, events in cases
        for event, origin in events
    ]


def starts(log: OCEL, activities: tuple[str, ...], object_type: str, part: str) -> list[tuple]:
    """(object, start of its week or month, number of events) without gaps."""
    return log.sql(
        f"""WITH done AS (
            SELECT DISTINCT e."ocel:eid" AS event, o."ocel:oid" AS object,
                   date_trunc('{part}', e."ocel:timestamp")::TIMESTAMP AS start
            FROM e2o JOIN events e USING ("ocel:eid") JOIN objects o USING ("ocel:oid")
            WHERE o."ocel:type" = '{object_type}'
            AND e."ocel:activity" IN (SELECT unnest(?::VARCHAR[]))
        ), span AS (
            SELECT unnest(generate_series(min(start), max(start), INTERVAL 1 {part})) AS start
            FROM done
        )
        SELECT o."ocel:oid", span.start, count(done.event)
        FROM objects o CROSS JOIN span
        LEFT JOIN done ON done.object = o."ocel:oid" AND done.start = span.start
        WHERE o."ocel:type" = '{object_type}' GROUP BY 1, 2 ORDER BY 1, 2""",
        [list(activities)],
    ).fetchall()


def interval_rows(log: OCEL) -> list[tuple[str, str, str, str, float]]:
    """Weekly meter readings of the forklifts, and the trucks' abrasion per month."""
    rows = []
    moves = ("Weigh", "Place in Stock", "Bring to Loading Bay", "Load to Vehicle")
    for forklift, start, count in starts(log, moves, "Forklift", "week"):
        used = FORKLIFT_STANDBY_KWH_PER_WEEK + FORKLIFT_KWH_PER_MOVE * count
        amount = round(used * varied(f"electricity:{forklift}:{start}", 0.95, 1.05), 3)
        rows.append((forklift, "electricity", start, start + timedelta(weeks=1), -amount))
    for truck, start, count in starts(log, ("Drive to Terminal",), "Truck", "month"):
        if count == 0:
            continue
        end = (start + timedelta(days=32)).replace(day=1)
        abraded = count * TRIP_KM * TYRE_ABRASION_KG_PER_KM
        amount = round(abraded * varied(f"tyres:{truck}:{start}", 0.9, 1.1), 4)
        rows.append((truck, "tyre_abrasion", start, end, amount))
    return [(object, flow, utc(start), utc(end), q) for object, flow, start, end, q in rows]


def utc(time: datetime) -> str:
    return f"{time:%Y-%m-%dT%H:%M:%SZ}"


def write(path: Path, header: list[str], rows: list) -> None:
    with path.open("w", encoding="utf-8", newline="") as file:
        writer = csv.writer(file, lineterminator="\n")
        writer.writerow(header)
        writer.writerows(rows)
    print(f"{path.relative_to(DATA)}: {len(rows)} rows")


def main() -> None:
    create_log(LOG)
    print(LOG.relative_to(DATA))
    with OCEL.read_duckdb(LOG, read_only=True) as log:
        write(EVENTS_CSV, ["event", "object", "flow", "quantity"], event_rows(log))
        write(INTERVALS_CSV, ["object", "flow", "start", "end", "quantity"], interval_rows(log))


if __name__ == "__main__":
    main()

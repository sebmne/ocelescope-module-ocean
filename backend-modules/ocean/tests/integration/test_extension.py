"""The sOCEL format: what is one, and that it survives the host."""

from pathlib import Path

import pytest
from conftest import edit, example_log, query
from fastapi.testclient import TestClient
from ocelescope import OCEL, OCELExtensionError
from ocelescope_backend.app.internal.session import Session

from ocelescope_module_ocean.adapters.extension import SOCEL


def socel_log(flows: str, quantities: str) -> OCEL:
    log = example_log()
    log.con.execute(
        'CREATE TABLE flows ("socel:flow" VARCHAR, "socel:flow_type" VARCHAR, "socel:unit" VARCHAR)'
    )
    log.con.execute(
        'CREATE TABLE flow_quantities ("ocel:eid" VARCHAR, "ocel:oid" VARCHAR, '
        '"socel:flow" VARCHAR, "socel:quantity" DOUBLE)'
    )
    log.con.execute(f"INSERT INTO flows VALUES {flows}")
    log.con.execute(f"INSERT INTO flow_quantities VALUES {quantities}")
    return log


def stored(session: Session, ocel_id: str) -> list[tuple[str, str, str, float]]:
    with session.get_ocel(ocel_id) as log:
        return log.sql(
            'SELECT "ocel:eid", "ocel:oid", "socel:flow", "socel:quantity" '
            "FROM flow_quantities ORDER BY ALL"
        ).fetchall()


POWER = "('power', 'energy', 'kWh')"


def test_two_tables_make_an_ocel_an_socel() -> None:
    SOCEL.from_ocel(socel_log(POWER, "('e1', 'm1', 'power', -1), ('e1', 'p1', 'power', 1)"))


@pytest.mark.parametrize(
    ("flows", "quantities", "reason"),
    [
        (f"{POWER}, {POWER}", "('e1', 'm1', 'power', 1)", "more than once"),
        ("('power', 'free text', 'kWh')", "('e1', 'm1', 'power', 1)", "no class 'free text'"),
        ("('power', NULL, 'kWh')", "('e1', 'm1', 'power', 1)", "needs a type"),
        (POWER, "('e1', 'm1', 'water', 1)", "not defined"),
        (POWER, "('e1', 'm1', NULL, 1)", "not defined"),
        (POWER, "(NULL, 'm1', 'power', 1)", "no event"),
        (POWER, "('e1', NULL, 'power', 1)", "no object"),
        (POWER, "('e1', 'm1', 'power', NULL)", "finite"),
        (POWER, "('e1', 'm1', 'power', 'nan')", "finite"),
        (POWER, "('e1', 'm1', 'power', 1), ('e1', 'm1', 'power', 2)", "more than one"),
    ],
)
def test_an_invalid_log_is_rejected_with_the_reason(
    flows: str, quantities: str, reason: str
) -> None:
    with pytest.raises(OCELExtensionError, match=reason):
        SOCEL.from_ocel(socel_log(flows, quantities))


def classify(log: OCEL, rows: str) -> OCEL:
    log.con.execute('CREATE TABLE object_classes ("ocel:type" VARCHAR, "socel:class" VARCHAR)')
    log.con.execute(f"INSERT INTO object_classes VALUES {rows}")
    return log


@pytest.mark.parametrize(
    ("rows", "reason"),
    [
        ("('part', 'op')", "no class 'op'"),
        ("('part', NULL)", "no class None"),
        ("(NULL, 'hu')", "exactly once"),
        ("('part', 'hu'), ('part', 'pr')", "exactly once"),
    ],
)
def test_invalid_classes_are_rejected_with_the_reason(rows: str, reason: str) -> None:
    log = classify(socel_log(POWER, "('e1', 'm1', 'power', 1)"), rows)
    with pytest.raises(OCELExtensionError, match=reason):
        SOCEL.from_ocel(log)


def test_an_socel_without_the_tables_of_classes_can_be_classified(
    client: TestClient, session: Session
) -> None:
    ocel_id = session.add_ocel(socel_log(POWER, "('e1', 'm1', 'power', 1)"), "older")
    read = client.get(f"/logs/{ocel_id}/socel")
    assert read.json()["classes"] == {"events": {}, "objects": {}}

    assert edit(client, ocel_id, classes={"objects": {"part": "hu"}}).status_code == 204
    changed = client.get(f"/logs/{ocel_id}/socel").json()["classes"]
    assert changed == {"events": {}, "objects": {"part": "hu"}}


def test_a_flow_without_quantities_counts_none(client: TestClient, session: Session) -> None:
    flows = f"{POWER}, ('waste', 'emission', 'kg')"
    log = socel_log(flows, "('e1', 'm1', 'power', 0), ('e1', 'p1', 'power', 1)")
    ocel_id = session.add_ocel(log, "log")
    saved = client.get(f"/logs/{ocel_id}/socel").json()["flows"]
    assert [(flow["name"], flow["quantities"]) for flow in saved] == [("power", 2), ("waste", 0)]


def test_a_plain_log_is_no_socel(client: TestClient, plain: str) -> None:
    response = client.get(f"/logs/{plain}/socel")
    assert response.status_code == 422
    assert "missing" in response.json()["detail"]


@pytest.mark.parametrize("extension", ["jsonocel", "xmlocel", "sqlite"])
def test_an_socel_survives_export_and_import(
    client: TestClient, session: Session, socel: str, tmp_path: Path, extension: str
) -> None:
    path = tmp_path / f"log.{extension}"
    intervals = "object,flow,start,end,quantity\nm1,power,2026-01-01,2026-01-02,1\n"
    assert edit(client, socel, added={"csv": {"content": intervals}}).status_code == 204
    given = {"events": {"mill part": "op"}, "objects": {"machine": "pr", "part": "hu"}}
    assert edit(client, socel, classes=given).status_code == 204
    session.export_ocel(socel, path)

    imported = session.add_ocel_from_file(path, "imported")

    assert client.get(f"/logs/{imported}/socel").json() == client.get(f"/logs/{socel}/socel").json()
    assert stored(session, imported) == stored(session, socel)
    times = "SELECT start_time, end_time FROM events WHERE start_time IS NOT NULL"
    assert query(session, imported, times) == query(session, socel, times)
    again = edit(client, imported, added={"csv": {"content": intervals}})
    assert again.status_code == 422
    assert "repeated interval" in again.json()["detail"]
    later = intervals.replace("2026-01-02", "2026-01-03")
    assert edit(client, imported, added={"csv": {"content": later}}).status_code == 204


@pytest.mark.parametrize("extension", ["jsonocel", "xmlocel", "sqlite"])
def test_whole_number_quantities_can_be_joined_by_fractions_after_import(
    client: TestClient, session: Session, tmp_path: Path, extension: str
) -> None:
    path = tmp_path / f"log.{extension}"
    with socel_log(POWER, "('e1', 'm1', 'power', -2)") as log:
        log.write(path)
    imported = session.add_ocel_from_file(path, "imported")

    added = {"csv": {"content": "event,object,flow,quantity\ne2,m2,power,-0.5\n"}}
    response = edit(client, imported, classes={"objects": {"machine": "pr"}}, added=added)

    assert response.status_code == 204, response.text
    assert [quantity for *_, quantity in stored(session, imported)] == [-2, -0.5]

"""How flows are generated from event attributes and CSV files."""

from datetime import datetime
from typing import Any

import pytest
from conftest import (
    HEAT,
    POWER,
    derive,
    edit,
    example_log,
    quantities,
    query,
    relations,
    resources,
    try_derive,
)
from fastapi.testclient import TestClient
from ocelescope_backend.app.internal.session import Session

EVENTS = "event,object,flow,quantity\n"
INTERVALS = "object,flow,start,end,quantity\n"
DUMMY_E3 = "packallparts.power"


def attribute(**changes: Any) -> dict[str, Any]:
    source = {"activity": "mill part", "attribute": "energy", "flow": "power"}
    return {**source, "direction": "consumed", **changes}


PACK = attribute(activity="pack all parts")


# --- event attributes


def test_an_attribute_prefers_a_resource_then_takes_any_then_the_dummy(
    client: TestClient, session: Session, plain: str
) -> None:
    log = derive(
        client,
        plain,
        flows=[POWER],
        attributes=[attribute(resourceType="operator"), PACK],
        classes=resources("machine", "operator"),
    )

    # e1 has no operator, only a machine; e2 has an operator; e3 has no resource.
    assert quantities(session, log, "power") == [
        ("e1", "m1", -2),
        ("e2", "op1", -3),
        ("e3", DUMMY_E3, -4),
    ]
    assert relations(session, log, "dummy origin") == [("e3", DUMMY_E3)]


def test_of_several_resources_the_first_is_taken_with_the_whole_amount(
    client: TestClient, session: Session, plain: str
) -> None:
    log = derive(
        client,
        plain,
        flows=[POWER],
        attributes=[attribute(direction="produced", resourceType="machine")],
        classes=resources("machine"),
    )
    assert quantities(session, log, "power")[1] == ("e2", "m1", 3)


def test_without_resources_every_activity_has_its_own_dummy(
    client: TestClient, session: Session, plain: str
) -> None:
    log = derive(client, plain, flows=[POWER], attributes=[attribute(), PACK])

    assert [origin for _, origin, _ in quantities(session, log, "power")] == [
        "millpart.power",
        "millpart.power",
        DUMMY_E3,
    ]
    assert query(
        session,
        log,
        'SELECT "ocel:oid" FROM objects WHERE "ocel:type" = \'Dummy Object\' ORDER BY 1',
    ) == [("millpart.power",), (DUMMY_E3,)]


@pytest.mark.parametrize(
    ("added", "reason"),
    [
        ({"attributes": [attribute(attribute="nope")]}, "no attribute"),
        ({"attributes": [attribute(attribute="ocel:eid")]}, "no attribute"),
        ({"attributes": [attribute(resourceType="ship")]}, "not a process resource"),
        ({"attributes": [attribute(resourceType="machine")]}, "not a process resource"),
        ({"attributes": [attribute(attribute="balance")]}, "negative"),
        ({"attributes": [attribute(attribute="note")]}, "invalid quantity: 1 rows (e.g. e1)"),
        ({"attributes": [attribute(), attribute()]}, "duplicate quantity: 4 rows"),
        ({"attributes": [attribute(activity="nope")]}, "no events of type 'nope'"),
        ({"attributes": [{**PACK, "attribute": "note"}]}, "no attribute 'note'"),
    ],
)
def test_an_unusable_attribute_is_rejected(
    client: TestClient, plain: str, added: dict[str, Any], reason: str
) -> None:
    response = try_derive(client, plain, flows=[POWER], **added)
    assert response.status_code == 422
    assert reason in response.json()["detail"]


def test_a_preferred_origin_is_related_to_events_of_the_activity(
    client: TestClient, session: Session, plain: str
) -> None:
    # Machines are resources, but packing is related to parts alone.
    unrelated = {**PACK, "resourceType": "machine"}
    given = {"flows": [POWER], "classes": resources("machine")}

    response = try_derive(client, plain, attributes=[unrelated], **given)

    assert response.status_code == 422
    assert response.json()["detail"] == (
        "No event of type 'pack all parts' is related to a 'machine'."
    )
    assert list(session.ocels) == [plain]


def test_only_events_of_the_activity_are_used(
    client: TestClient, session: Session, plain: str
) -> None:
    log = derive(client, plain, flows=[POWER], attributes=[PACK])
    assert quantities(session, log, "power") == [("e3", DUMMY_E3, -4)]


def test_negative_amounts_of_other_activities_do_not_matter(
    client: TestClient, session: Session
) -> None:
    log = example_log()
    log.con.execute("UPDATE events SET balance = 5 WHERE \"ocel:eid\" = 'e3'")
    ocel_id = session.add_ocel(log, "plant")
    source = {**PACK, "attribute": "balance"}
    derived = derive(client, ocel_id, flows=[POWER], attributes=[source])
    assert quantities(session, derived, "power") == [("e3", DUMMY_E3, -5)]


# --- checks without saving


def check(client: TestClient, ocel_id: str, **edits: Any) -> dict[str, Any]:
    response = client.post(f"/logs/{ocel_id}/check", json=edits)
    assert response.status_code == 200, response.text
    return response.json()


def test_a_check_tells_the_origins_without_changing_anything(
    client: TestClient, session: Session, plain: str
) -> None:
    before = session.ocels[plain].db_path.read_bytes()

    # The flow is not defined yet.
    result = check(
        client,
        plain,
        classes=resources("machine"),
        added={"attributes": [attribute(resourceType="machine"), PACK]},
    )

    assert result == {
        "rows": 3,
        "issues": [],
        "origins": [
            {"flow": "power", "objectType": "machine", "quantities": 2},
            {"flow": "power", "objectType": None, "quantities": 1},
        ],
        "csv": None,
    }
    assert session.ocels[plain].db_path.read_bytes() == before
    assert list(session.ocels) == [plain]


@pytest.mark.parametrize("unlinked", ["link", "dummy"])
def test_a_check_tells_which_choices_a_csv_needs(
    client: TestClient, plain: str, unlinked: str
) -> None:
    # Related, not related, without an object, and not a resource.
    rows = "e1,m1,power,1\ne1,m2,heat,1\ne3,,power,1\ne2,p1,power,1\n"
    csv = {"content": EVENTS + rows, "unlinked": unlinked}

    result = check(client, plain, classes=resources("machine"), added={"csv": csv})

    facts = result["csv"]
    assert (facts["form"], facts["unlinked"], facts["withoutObject"]) == ("event", 1, 1)
    assert facts["origins"] == result["origins"]
    assert result["issues"] == [
        {
            "kind": "not_a_resource",
            "rows": 1,
            "examples": [
                {
                    "row": 4,
                    "values": {"event": "e2", "object": "p1", "flow": "power", "quantity": "1"},
                }
            ],
            "objectType": "part",
        }
    ]
    heat = {"flow": "heat", "objectType": None if unlinked == "dummy" else "machine"}
    assert {**heat, "quantities": 1} in result["origins"]


def test_a_check_knows_interval_files_and_needs_no_sources(client: TestClient, plain: str) -> None:
    content = f"{INTERVALS}m1,power,2026-01-01,2026-01-02,1\n"
    result = check(client, plain, classes=resources("machine"), added={"csv": {"content": content}})
    origin = {"flow": "power", "objectType": "machine", "quantities": 1}
    assert result["csv"] == {
        "form": "interval",
        "unlinked": 0,
        "withoutObject": 0,
        "origins": [origin],
    }
    assert check(client, plain)["rows"] == 0


def test_the_origins_of_a_csv_are_told_apart_from_those_of_attributes(
    client: TestClient, plain: str
) -> None:
    added = {"csv": {"content": f"{EVENTS}e1,m1,heat,1\n"}, "attributes": [PACK]}
    result = check(client, plain, classes=resources("machine"), added=added)
    heat = {"flow": "heat", "objectType": "machine", "quantities": 1}
    assert result["csv"]["origins"] == [heat]
    assert result["origins"] == [heat, {"flow": "power", "objectType": None, "quantities": 1}]


def test_objects_that_are_no_resources_are_counted_by_type(client: TestClient, plain: str) -> None:
    rows = "e1,m1,power,1\ne1,p1,power,1\ne2,p1,power,1\n"
    issues = check(client, plain, added={"csv": {"content": EVENTS + rows}})["issues"]
    assert [(issue["kind"], issue["objectType"], issue["rows"]) for issue in issues] == [
        ("not_a_resource", "machine", 1),
        ("not_a_resource", "part", 2),
    ]


def test_an_issue_shows_what_was_written(client: TestClient, plain: str) -> None:
    def example(content: str) -> dict[str, Any]:
        result = check(
            client, plain, classes=resources("machine"), added={"csv": {"content": content}}
        )
        (issue,) = result["issues"]
        return issue["examples"][0]

    assert example(f'{EVENTS}e1,m1,power,"1,5"\n')["values"]["quantity"] == "1,5"
    assert example(f"{EVENTS},m1,power,1\n") == {
        "row": 1,
        "values": {"object": "m1", "flow": "power", "quantity": "1"},
    }
    # The event of an interval is generated, so it is not shown.
    assert example(f"{INTERVALS}m1,power,soon,2026-01-01,1\n") == {
        "row": 1,
        "values": {
            "object": "m1",
            "flow": "power",
            "quantity": "1",
            "start": "soon",
            "end": "2026-01-01",
        },
    }


def test_rows_of_a_csv_come_first_among_the_examples(client: TestClient, plain: str) -> None:
    added = {
        "csv": {"content": f"{EVENTS}e1,m1,power,1\n"},
        "attributes": [attribute()],
    }
    (issue,) = check(client, plain, classes=resources("machine"), added=added)["issues"]
    assert issue["kind"] == "duplicate_quantity"
    first, second = issue["examples"]
    assert (first["row"], second["row"]) == (1, None)
    assert second["values"] == {"event": "e1", "object": "m1", "flow": "power", "quantity": "2.0"}


def test_a_check_sees_the_other_edits(client: TestClient, socel: str) -> None:
    again = {"csv": {"content": f"{EVENTS}e1,m1,power,1\n"}}
    assert check(client, socel, added=again)["issues"][0]["kind"] == "duplicate_quantity"
    # Removing the flow makes room for its name.
    assert check(client, socel, removed=["power"], added=again)["issues"] == []
    assert len(client.get(f"/logs/{socel}/socel").json()["flows"]) == 2


# --- CSV mode 1: events with an object


def test_a_related_object_is_the_origin_without_a_new_relation(
    client: TestClient, session: Session, plain: str
) -> None:
    csv = {"content": f"{EVENTS}e1,m1,power,-1\n"}
    log = derive(client, plain, flows=[POWER], csv=csv, classes=resources("machine"))
    assert quantities(session, log, "power") == [("e1", "m1", -1)]
    assert query(session, log, "SELECT count(*) FROM e2o") == [(9,)]


@pytest.mark.parametrize(
    ("unlinked", "origin", "qualifier"),
    [("link", "m2", "origin"), ("dummy", "millpart.power", "dummy origin")],
)
def test_an_unrelated_object_is_related_or_replaced_by_the_dummy(
    client: TestClient,
    session: Session,
    plain: str,
    unlinked: str,
    origin: str,
    qualifier: str,
) -> None:
    csv = {"content": f"{EVENTS}e1,m2,power,-1\n", "unlinked": unlinked}
    log = derive(client, plain, flows=[POWER], csv=csv, classes=resources("machine"))
    assert quantities(session, log, "power") == [("e1", origin, -1)]
    assert relations(session, log, qualifier) == [("e1", origin)]


@pytest.mark.parametrize("unlinked", ["link", "dummy"])
def test_an_unknown_object_is_never_replaced(client: TestClient, plain: str, unlinked: str) -> None:
    csv = {"content": f"{EVENTS}e1,m9,power,-1\n", "unlinked": unlinked}
    response = try_derive(client, plain, flows=[POWER], csv=csv)
    assert "unknown object" in response.json()["detail"]


@pytest.mark.parametrize("classes", [{}, {"part": "hu"}])
@pytest.mark.parametrize("unlinked", ["link", "dummy"])
# p1 is related to e1, p2 is not.
@pytest.mark.parametrize("row", ["e1,p1", "e1,p2"])
def test_an_object_that_is_no_resource_is_neither_taken_nor_replaced(
    client: TestClient, plain: str, classes: dict[str, str], unlinked: str, row: str
) -> None:
    csv = {"content": f"{EVENTS}{row},power,-1\n", "unlinked": unlinked}
    given = {"objects": {"machine": "pr", **classes}}
    response = try_derive(client, plain, flows=[POWER], csv=csv, classes=given)
    assert response.status_code == 422
    assert "not a resource: 1 rows (e.g. row 1)" in response.json()["detail"]


def test_the_classes_of_the_same_edit_decide_which_objects_can_be_named(
    client: TestClient, session: Session, plain: str
) -> None:
    log = derive(
        client,
        plain,
        flows=[POWER],
        csv={"content": f"{EVENTS}e1,m1,power,-1\n"},
        classes=resources("machine"),
    )
    added = {"csv": {"content": f"{EVENTS}e2,m2,power,-2\n"}}
    no_resource = edit(client, log, classes={"objects": {"machine": "hu"}}, added=added)
    assert no_resource.status_code == 422

    # Quantities that are there keep their origin, whatever its class becomes.
    assert edit(client, log, classes={"objects": {"machine": "hu"}}).status_code == 204
    assert quantities(session, log, "power") == [("e1", "m1", -1)]


# --- CSV mode 2: intervals


def test_every_interval_gets_a_dummy_event(
    client: TestClient, session: Session, plain: str
) -> None:
    content = (
        f"{INTERVALS}"
        "m1,power,2026-01-01T00:00:00Z,2026-01-01T01:00:00Z,-1\n"
        "m1,power,2026-01-01T02:00:00+01:00,2026-01-01T03:00:00+01:00,-2\n"
        "m2,power,2026-01-01 00:00:00,2026-01-01 00:00:00,3\n"
    )
    log = derive(
        client, plain, flows=[POWER], csv={"content": content}, classes=resources("machine")
    )

    assert quantities(session, log, "power") == [
        ("e_iv_m1_power_1", "m1", -1),
        ("e_iv_m1_power_2", "m1", -2),
        ("e_iv_m2_power_1", "m2", 3),
    ]
    assert relations(session, log, "measured object") == [
        ("e_iv_m1_power_1", "m1"),
        ("e_iv_m1_power_2", "m1"),
        ("e_iv_m2_power_1", "m2"),
    ]
    assert query(
        session,
        log,
        'SELECT "ocel:activity", "ocel:timestamp", start_time, end_time FROM events '
        "WHERE \"ocel:eid\" = 'e_iv_m1_power_2'",
    ) == [
        (
            "machine power interval",
            datetime(2026, 1, 1, 1),
            datetime(2026, 1, 1, 1),
            datetime(2026, 1, 1, 2),
        )
    ]


def test_interval_events_are_numbered_on_by_later_imports(
    client: TestClient, session: Session, plain: str
) -> None:
    def content(start: int) -> dict[str, str]:
        row = f"m1,power,2026-01-0{start}T00:00:00Z,2026-01-0{start}T01:00:00Z,-1\n"
        return {"content": f"{INTERVALS}{row}"}

    log = derive(client, plain, flows=[POWER], csv=content(1), classes=resources("machine"))
    assert edit(client, log, added={"csv": content(2)}).status_code == 204
    assert [event for event, *_ in quantities(session, log, "power")] == [
        "e_iv_m1_power_1",
        "e_iv_m1_power_2",
    ]


def test_an_interval_is_added_once_however_it_is_written(
    client: TestClient, session: Session, plain: str
) -> None:
    def csv(*rows: str) -> dict[str, str]:
        return {"content": INTERVALS + "".join(f"{row}\n" for row in rows)}

    first = "m1,power,2026-01-01T00:00:00Z,2026-01-01T01:00:00Z,-1"
    same = "m1,power,2026-01-01T01:00:00+01:00,2026-01-01 01:00:00,-2"
    given = {"classes": resources("machine"), "flows": [POWER]}
    twice = try_derive(client, plain, csv=csv(first, same), **given)
    assert "repeated interval: 2 rows (e.g. row 1, row 2)" in twice.json()["detail"]

    log = derive(client, plain, csv=csv(first), **given)
    again = edit(client, log, added={"csv": csv(same)})
    assert "repeated interval: 1 rows" in again.json()["detail"]
    others = [first.replace("m1", "m2"), first.replace("01:00:00Z", "02:00:00Z")]
    assert edit(client, log, added={"csv": csv(*others)}).status_code == 204
    assert len(quantities(session, log, "power")) == 3


def test_a_repeated_interval_is_found_by_the_flow_it_now_has(
    client: TestClient, plain: str
) -> None:
    csv = {"content": f"{INTERVALS}m1,power,2026-01-01,2026-01-02,1\n"}
    log = derive(client, plain, flows=[POWER], csv=csv, classes=resources("machine"))
    grid = {"name": "power", "flow": {**POWER, "name": "grid"}}
    assert edit(client, log, changed=[grid]).status_code == 204

    as_grid = {"csv": {**csv, "flowNames": {"power": "grid"}}}
    assert check(client, log, added=as_grid)["issues"][0]["kind"] == "repeated_interval"
    # Removing the flow removes its intervals.
    assert check(client, log, removed=["grid"], added=as_grid)["issues"] == []


def test_interval_ids_stay_unique_when_names_run_into_each_other(
    client: TestClient, session: Session
) -> None:
    log = example_log()
    log.con.execute("INSERT INTO objects VALUES ('m1_a', 'machine')")
    ocel_id = session.add_ocel(log, "plant")
    times = "2026-01-01T00:00:00Z,2026-01-01T01:00:00Z"
    derived = derive(
        client,
        ocel_id,
        flows=[{**POWER, "name": "b"}, {**POWER, "name": "a_b"}],
        csv={"content": f"{INTERVALS}m1_a,b,{times},1\nm1,a_b,{times},1\n"},
        classes=resources("machine"),
    )
    assert quantities(session, derived, "b") == [("e_iv_m1_a_b_1", "m1_a", 1)]
    assert quantities(session, derived, "a_b") == [("e_iv_m1_a_b_2", "m1", 1)]


# --- CSV mode 3: events without an object


@pytest.mark.parametrize("header", ["event,flow,quantity", "event,object,flow,quantity"])
def test_the_only_resource_is_the_origin_and_the_dummy_otherwise(
    client: TestClient, session: Session, plain: str, header: str
) -> None:
    blank = "," if "object" in header else ""
    content = f"{header}\n" + "".join(f"{e},{blank}power,-1\n" for e in ("e1", "e2", "e3"))
    log = derive(
        client, plain, flows=[POWER], csv={"content": content}, classes=resources("machine")
    )

    # e1 has one machine, related twice; e2 has two; e3 has none.
    assert quantities(session, log, "power") == [
        ("e1", "m1", -1),
        ("e2", "millpart.power", -1),
        ("e3", DUMMY_E3, -1),
    ]
    assert relations(session, log, "dummy origin") == [
        ("e2", "millpart.power"),
        ("e3", DUMMY_E3),
    ]


def test_handling_units_are_never_inferred_as_origins(
    client: TestClient, session: Session, plain: str
) -> None:
    # p1 is the only handling unit of e1, and m1 has no class.
    log = derive(
        client,
        plain,
        flows=[POWER],
        csv={"content": "event,flow,quantity\ne1,power,-1\n"},
        classes={"objects": {"part": "hu"}},
    )
    assert quantities(session, log, "power") == [("e1", "millpart.power", -1)]


def test_classes_of_the_same_edit_decide_the_origin(
    client: TestClient, session: Session, plain: str
) -> None:
    csv = {"content": "event,flow,quantity\ne1,power,-1\n"}
    log = derive(client, plain, flows=[POWER], csv=csv)
    added = {"flows": [HEAT], "csv": {"content": "event,flow,quantity\ne1,heat,1\n"}}

    assert edit(client, log, classes=resources("machine"), added=added).status_code == 204

    # What was there before keeps its origin.
    assert quantities(session, log, "power") == [("e1", "millpart.power", -1)]
    assert quantities(session, log, "heat") == [("e1", "m1", 1)]


def test_the_only_resource_is_not_taken_if_not_wanted(
    client: TestClient, session: Session, plain: str
) -> None:
    csv = {"content": "event,flow,quantity\ne1,power,-1\n", "inferOrigin": False}
    log = derive(client, plain, flows=[POWER], csv=csv, classes=resources("machine"))
    assert quantities(session, log, "power") == [("e1", "millpart.power", -1)]


# --- names of dummies


def test_events_of_one_activity_share_a_dummy_per_flow(
    client: TestClient, session: Session, plain: str
) -> None:
    content = "event,flow,quantity\ne1,power,-1\ne2,power,-1\ne1,heat,1\n"
    log = derive(client, plain, flows=[POWER, HEAT], csv={"content": content})
    assert {origin for _, origin, _ in quantities(session, log, "power")} == {"millpart.power"}
    assert quantities(session, log, "heat") == [("e1", "millpart.heat", 1)]


def test_a_dummy_does_not_take_the_name_of_an_object(client: TestClient, session: Session) -> None:
    log = example_log()
    log.con.execute("INSERT INTO objects VALUES ('millpart.power', 'part')")
    response = try_derive(
        client, session.add_ocel(log, "plant"), flows=[POWER], attributes=[attribute()]
    )
    assert response.status_code == 409
    assert "millpart.power" in response.json()["detail"]


def test_activities_do_not_share_a_dummy_at_once_or_one_after_the_other(
    client: TestClient, session: Session
) -> None:
    log = example_log()
    log.con.execute("UPDATE events SET \"ocel:activity\" = 'millpart' WHERE \"ocel:eid\" = 'e2'")
    plain = session.add_ocel(log, "plant")
    other = attribute(activity="millpart")
    at_once = try_derive(client, plain, flows=[POWER], attributes=[attribute(), other])
    assert at_once.status_code == 409

    derived = derive(client, plain, flows=[POWER], attributes=[attribute()])
    later = edit(client, derived, added={"attributes": [other]})
    assert later.status_code == 409
    assert "millpart.power" in later.json()["detail"]


# --- files


@pytest.mark.parametrize(
    ("content", "reason"),
    [
        ("", "needs the columns"),
        ("object,flow,quantity\nm1,power,1\n", "needs the columns"),
        ("event,event,flow,quantity\n", "more than once"),
        ("event,Event,flow,quantity\n", "more than once"),
        ("event,flow,quantity,start,end\n", "either event, or start and end"),
        (EVENTS, "no flow quantities"),
        (f"{EVENTS}e1,m1\n", "cannot be read"),
        (f"{EVENTS},m1,power,1\n", "missing event"),
        (f"{EVENTS}e9,m1,power,1\n", "unknown event"),
        (f"{EVENTS}e1,,,1\n", "missing flow"),
        (f"{EVENTS}e1,m1,power,much\n", "invalid quantity"),
        (f"{EVENTS}e1,m1,power,inf\n", "invalid quantity"),
        (f"{EVENTS}e1,m1,power,1\ne1,m1,power,1\n", "duplicate quantity: 2 rows"),
        (f"{EVENTS}e1,m1,water,1\n", "need a type and a unit: water"),
        (f"{INTERVALS},power,2026-01-01,2026-01-02,1\n", "missing object"),
        (f"{INTERVALS}m9,power,2026-01-01,2026-01-02,1\n", "unknown object"),
        (f"{INTERVALS}p1,power,2026-01-01,2026-01-02,1\n", "not a resource"),
        (f"{INTERVALS}m1,,2026-01-01,2026-01-02,1\n", "missing flow"),
        (f"{INTERVALS}m1,power,2026-01-02,2026-01-01,1\n", "invalid interval"),
        (f"{INTERVALS}m1,power,soon,2026-01-01,1\n", "invalid interval"),
    ],
)
def test_an_invalid_csv_is_rejected_as_a_whole(
    client: TestClient, session: Session, plain: str, content: str, reason: str
) -> None:
    response = try_derive(
        client, plain, flows=[POWER], csv={"content": content}, classes=resources("machine")
    )
    assert response.status_code == 422
    assert reason in response.json()["detail"]
    assert list(session.ocels) == [plain]


def test_a_spreadsheet_csv_can_be_read(client: TestClient, session: Session, plain: str) -> None:
    content = '﻿Flow;Quantity;note;Object;Event\r\n power ;-1.5;"a;b";m1;e1\r\n'
    log = derive(
        client, plain, flows=[POWER], csv={"content": content}, classes=resources("machine")
    )
    assert quantities(session, log, "power") == [("e1", "m1", -1.5)]


def test_the_flows_of_a_csv_can_be_listed(client: TestClient) -> None:
    content = "id,Energy type\n1,power\n2, heat \n3,power\n4,\n"
    response = client.post("/csv-flows", json={"content": content, "column": "Energy type"})
    assert response.json() == [{"name": "heat", "rows": 1}, {"name": "power", "rows": 2}]

    for column in ("energy type", ""):
        body = {"content": content, "column": column}
        assert client.post("/csv-flows", json=body).status_code == 422


def test_a_column_with_too_many_values_does_not_name_flows(client: TestClient) -> None:
    for values, status in ((100, 200), (101, 422)):
        content = "id\n" + "".join(f"{value}\n" for value in range(values))
        response = client.post("/csv-flows", json={"content": content, "column": "id"})
        assert response.status_code == status


def test_a_csv_is_previewed_by_its_named_columns(client: TestClient) -> None:
    # A column without a name, a quoted delimiter, an empty line, and a short row.
    content = '\ufeff;Event ID;Menge\r\n0; e1 ;"1;5"\r\n\r\n1;e2\r\n2;e3;3\r\n3;e4;4\r\n'
    response = client.post("/csv-preview", json={"content": content})
    assert response.json() == {
        "columns": ["Event ID", "Menge"],
        "rows": [["e1", "1;5"], ["e2", ""], ["e3", "3"]],
    }


@pytest.mark.parametrize("content", ["", "\n", ",,\n1,2,3\n", "a,a\n"])
def test_a_csv_without_distinct_columns_has_no_preview(client: TestClient, content: str) -> None:
    assert client.post("/csv-preview", json={"content": content}).status_code == 422


# --- columns and flows that are matched


def test_columns_and_flows_can_have_any_names(
    client: TestClient, session: Session, plain: str
) -> None:
    # `event` is a column, but not the one of the field.
    content = ",event,ID,Where,Kind,Menge\n0,x,e1,m1,Strom,-1\n1,y,e2,m2,heat,2\n"
    columns = {"event": "ID", "object": "Where", "flow": "Kind", "quantity": "Menge"}
    csv = {"content": content, "columns": columns, "flowNames": {"Strom": "power"}}
    log = derive(client, plain, flows=[POWER, HEAT], csv=csv, classes=resources("machine"))
    assert quantities(session, log, "power") == [("e1", "m1", -1)]
    assert quantities(session, log, "heat") == [("e2", "m2", 2)]


def test_matched_flows_can_swap_names_and_name_intervals(
    client: TestClient, session: Session, plain: str
) -> None:
    content = "o,f,von,bis,q\nm1,power,2026-01-01,2026-01-02,1\nm1,heat,2026-01-01,2026-01-02,2\n"
    columns = {"object": "o", "flow": "f", "start": "von", "end": "bis", "quantity": "q"}
    swapped = {"power": "heat", "heat": "power"}
    csv = {"content": content, "columns": columns, "flowNames": swapped}
    log = derive(client, plain, flows=[POWER, HEAT], csv=csv, classes=resources("machine"))
    assert quantities(session, log, "heat") == [("e_iv_m1_heat_1", "m1", 1)]
    assert quantities(session, log, "power") == [("e_iv_m1_power_1", "m1", 2)]


def test_an_object_column_that_is_not_chosen_is_not_used(
    client: TestClient, session: Session, plain: str
) -> None:
    columns = {"event": "event", "flow": "flow", "quantity": "quantity"}
    csv = {"content": f"{EVENTS}e1,unknown,power,1\n", "columns": columns}
    log = derive(client, plain, flows=[POWER], csv=csv, classes=resources("machine"))
    assert quantities(session, log, "power") == [("e1", "m1", 1)]


@pytest.mark.parametrize(
    ("change", "reason"),
    [
        ({"quantity": "amount"}, "no column 'amount'"),
        ({"quantity": "flow"}, "chosen more than once"),
        ({"start": "object"}, "either event, or start and end"),
    ],
)
def test_chosen_columns_have_to_fit(
    client: TestClient, plain: str, change: dict[str, str], reason: str
) -> None:
    columns = {"event": "event", "flow": "flow", "quantity": "quantity", **change}
    csv = {"content": f"{EVENTS}e1,m1,power,1\n", "columns": columns}
    response = try_derive(client, plain, flows=[POWER], csv=csv)
    assert response.status_code == 422
    assert reason in response.json()["detail"]


def test_intervals_need_attributes_that_can_hold_times(
    client: TestClient, session: Session
) -> None:
    log = example_log()
    log.con.execute("ALTER TABLE events ADD COLUMN start_time DOUBLE")
    response = try_derive(
        client,
        session.add_ocel(log, "plant"),
        flows=[POWER],
        csv={"content": f"{INTERVALS}m1,power,2026-01-01,2026-01-02,1\n"},
        classes=resources("machine"),
    )
    assert response.status_code == 422
    assert "start_time" in response.json()["detail"]

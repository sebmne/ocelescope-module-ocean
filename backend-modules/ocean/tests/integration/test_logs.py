"""Making sOCELs and changing them, with real logs in a real session."""

from copy import deepcopy
from typing import Any

import pytest
from conftest import CSV, HEAT, POWER, derive, edit, quantities, query, resources, try_derive
from fastapi.testclient import TestClient
from ocelescope import EventTypeFilter
from ocelescope_backend.app.internal.session import Session

DUMMY = "packallparts.heat"


def names(client: TestClient, ocel_id: str) -> list[str]:
    response = client.get(f"/logs/{ocel_id}/socel")
    assert response.status_code == 200, response.text
    return [flow["name"] for flow in response.json()["flows"]]


def keep(session: Session, ocel_id: str, *activities: str) -> None:
    session.set_filter(
        ocel_id, "test", [EventTypeFilter(event_types=list(activities), mode="include")]
    )


def change(name: str, **flow: Any) -> dict[str, Any]:
    return {"name": name, "flow": {**POWER, "name": name, **flow}}


def test_deriving_leaves_the_source_alone_and_says_where_the_new_log_is(
    client: TestClient, session: Session, plain: str
) -> None:
    response = try_derive(
        client, plain, flows=[POWER, HEAT], csv={"content": CSV}, classes=resources("machine")
    )
    created = response.json()["ocelId"]

    assert response.headers["location"].endswith(f"/logs/{created}/socel")
    assert session.ocels[created].name == "sOCEL"
    assert client.get(f"/logs/{created}/socel").json()["flows"] == [
        {**HEAT, "quantities": 1, "activities": ["pack all parts"]},
        {**POWER, "quantities": 2, "activities": ["mill part"]},
    ]
    assert client.get(f"/logs/{plain}/socel").status_code == 422


def test_only_ocels_are_derived_and_only_socels_are_edited(
    client: TestClient, session: Session, plain: str, socel: str
) -> None:
    before = session.ocels[plain].db_path.read_bytes()
    added = {"flows": [POWER], "csv": {"content": CSV}}

    assert try_derive(client, socel, **added).status_code == 409
    assert edit(client, plain, added=added).status_code == 409
    assert session.ocels[plain].db_path.read_bytes() == before


def test_deriving_uses_the_filtered_view(client: TestClient, session: Session, plain: str) -> None:
    keep(session, plain, "mill part")
    source = {
        "activity": "mill part",
        "attribute": "energy",
        "flow": "power",
        "direction": "consumed",
    }
    derived = derive(client, plain, flows=[POWER], attributes=[source])
    assert [event for event, *_ in quantities(session, derived, "power")] == ["e1", "e2"]


def test_all_edits_are_saved_together(client: TestClient, session: Session, socel: str) -> None:
    old_file = session.ocels[socel].db_path
    water = {"name": "water", "type": "material.auxiliary.fluid.water", "unit": "l"}

    response = edit(
        client,
        socel,
        removed=["heat"],
        changed=[{"name": "power", "flow": {**POWER, "name": "grid/EU"}}],
        added={"flows": [water], "csv": {"content": "event,flow,quantity\ne1,water,-1\n"}},
    )

    assert response.status_code == 204, response.text
    assert names(client, socel) == ["grid/EU", "water"]
    assert quantities(session, socel, "grid/EU") == [("e1", "m1", -10), ("e2", "m2", -5.5)]
    assert quantities(session, socel, "water") == [("e1", "m1", -1)]
    assert session.ocels[socel].name == "sOCEL"
    assert not old_file.exists()


def test_one_invalid_edit_leaves_everything_as_it_was(
    client: TestClient, session: Session, socel: str
) -> None:
    added = {"csv": {"content": "event,flow,quantity\ne9,power,1\n"}}
    response = edit(
        client, socel, removed=["heat"], changed=[change("power", unit="Wh")], added=added
    )
    assert response.status_code == 422
    assert names(client, socel) == ["heat", "power"]
    assert quantities(session, socel, "power")[0] == ("e1", "m1", -10)


def test_flows_swap_names_with_their_quantities(
    client: TestClient, session: Session, socel: str
) -> None:
    swap = [
        {"name": "power", "flow": HEAT},
        {"name": "heat", "flow": POWER},
    ]
    assert edit(client, socel, changed=swap).status_code == 204
    assert quantities(session, socel, "power") == [("e3", DUMMY, 2)]
    assert len(quantities(session, socel, "heat")) == 2


def test_removing_a_flow_removes_the_dummies_only_it_used(
    client: TestClient, session: Session, socel: str
) -> None:
    intervals = "object,flow,start,end,quantity\nm1,heat,2026-01-01,2026-01-02,1\n"
    assert edit(client, socel, added={"csv": {"content": intervals}}).status_code == 204
    generated = (
        "SELECT (SELECT count(*) FROM events), (SELECT count(*) FROM objects), "
        "(SELECT count(*) FROM e2o)"
    )
    # Heat added a dummy object and a dummy event, each with one relation.
    assert query(session, socel, generated) == [(4, 6, 11)]

    assert edit(client, socel, removed=["heat"]).status_code == 204

    assert query(session, socel, generated) == [(3, 5, 9)]
    assert edit(client, socel, removed=["power"]).status_code == 409


def test_a_filtered_socel_is_one_and_keeps_its_dummy_object(
    client: TestClient, session: Session, socel: str
) -> None:
    keep(session, socel, "pack all parts")

    assert names(client, socel) == ["heat", "power"]
    with session.get_ocel(socel) as log:
        assert DUMMY in set(log.objects.df["ocel:oid"])


def test_editing_a_filtered_log_changes_the_original_and_refreshes_the_view(
    client: TestClient, session: Session, socel: str
) -> None:
    keep(session, socel, "pack all parts")

    assert edit(client, socel, changed=[change("power", unit="Wh")]).status_code == 204

    assert client.get(f"/logs/{socel}/socel").json()["flows"][1]["unit"] == "Wh"
    # The quantities are not converted.
    assert quantities(session, socel, "power") == [("e1", "m1", -10), ("e2", "m2", -5.5)]
    with session.get_ocel(socel) as view:
        assert view.sql('SELECT "ocel:eid" FROM events').fetchall() == [("e3",)]


def test_a_change_has_no_scale_any_more(client: TestClient, session: Session, socel: str) -> None:
    response = edit(client, socel, changed=[{**change("power", unit="Wh"), "scale": 2}])
    assert response.status_code == 204
    assert quantities(session, socel, "power")[0] == ("e1", "m1", -10)


def test_a_failed_save_keeps_the_log(
    client: TestClient, session: Session, socel: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    handle = session.ocels[socel]
    files = set(handle.db_path.parent.iterdir())

    def fail(*_: object) -> None:
        raise RuntimeError("cannot filter")

    with monkeypatch.context() as patch:
        patch.setattr(handle, "set_filters", fail)
        with pytest.raises(RuntimeError, match="cannot filter"):
            edit(client, socel, removed=["heat"])

    assert set(handle.db_path.parent.iterdir()) == files
    assert names(client, socel) == ["heat", "power"]


def classes(client: TestClient, ocel_id: str) -> dict[str, dict[str, str]]:
    return client.get(f"/logs/{ocel_id}/socel").json()["classes"]


def test_the_taxonomies_can_be_read(client: TestClient) -> None:
    def leaf(path: str, label: str) -> dict[str, Any]:
        return {"path": path, "label": label, "children": []}

    taxonomies = client.get("/taxonomies").json()
    material = taxonomies["flows"][1]
    fluid = material["children"][1]["children"][0]
    assert fluid["children"][0] == leaf("material.auxiliary.fluid.water", "Water")
    assert taxonomies == {
        "events": [leaf("op", "Operation")],
        "objects": [leaf("hu", "Handling Unit"), leaf("pr", "Process Resource")],
        "flows": [
            {
                "path": "energy",
                "label": "Energy",
                "children": [
                    leaf("energy.electricity", "Electricity"),
                    leaf("energy.fuel", "Fuel"),
                    leaf("energy.gas", "Gas"),
                ],
            },
            material,
            leaf("emission", "Emission"),
        ],
        "resource": "pr",
    }


@pytest.mark.parametrize("path", ["energy", "material.auxiliary", "emission"])
def test_a_flow_can_have_a_type_of_any_level(client: TestClient, socel: str, path: str) -> None:
    assert edit(client, socel, changed=[change("power", type=path)]).status_code == 204
    assert client.get(f"/logs/{socel}/socel").json()["flows"][1]["type"] == path


def test_a_flow_cannot_have_another_type(client: TestClient, socel: str) -> None:
    response = edit(client, socel, changed=[change("power", type="something")])
    assert response.status_code == 422
    assert "no class 'something'" in response.json()["detail"]


def test_classes_are_saved_and_changed_one_by_one(client: TestClient, plain: str) -> None:
    given = {"events": {"mill part": "op"}, "objects": {"part": "hu", "machine": "pr"}}
    log = derive(client, plain, classes=given, flows=[POWER, HEAT], csv={"content": CSV})
    assert classes(client, log) == given

    change = {"events": {"pack all parts": "op"}, "objects": {"part": None}}
    assert edit(client, log, classes=change).status_code == 204
    assert classes(client, log) == {
        "events": {"mill part": "op", "pack all parts": "op"},
        "objects": {"machine": "pr"},
    }


@pytest.mark.parametrize(
    ("change", "reason"),
    [
        ({"events": {"mill part": "pr"}}, "no class 'pr'"),
        ({"objects": {"part": "op"}}, "no class 'op'"),
        ({"objects": {"ship": "hu"}}, "'ship'"),
    ],
)
def test_invalid_classes_are_rejected(
    client: TestClient, socel: str, change: dict[str, Any], reason: str
) -> None:
    response = edit(client, socel, classes=change)
    assert response.status_code == 422
    assert reason in response.json()["detail"]
    assert classes(client, socel) == {"events": {}, "objects": {"machine": "pr"}}


def test_classes_go_with_the_types_a_removed_flow_generated(client: TestClient, socel: str) -> None:
    intervals = "object,flow,start,end,quantity\nm1,heat,2026-01-01,2026-01-02,1\n"
    assert edit(client, socel, added={"csv": {"content": intervals}}).status_code == 204
    given = {"machine heat interval": "op", "mill part": "op"}
    assert edit(client, socel, classes={"events": given}).status_code == 204

    assert edit(client, socel, removed=["heat"]).status_code == 204

    assert classes(client, socel)["events"] == {"mill part": "op"}


def test_every_unit_is_offered_once_and_in_order(client: TestClient) -> None:
    units = client.get("/units").json()
    symbols = [unit["symbol"] for unit in units]
    assert symbols == [
        *("Wh", "kWh", "MWh", "GWh", "J", "kJ", "MJ", "GJ"),
        *("mg", "g", "kg", "t", "ml", "l", "m3", "m", "km", "m2", "pcs"),
    ]
    assert {"symbol": "m3", "label": "m³"} in units
    assert all(symbol.isascii() for symbol in symbols)
    assert len({unit["label"] for unit in units}) == len(units)


def test_another_unit_is_rejected(
    client: TestClient, session: Session, plain: str, socel: str
) -> None:
    flow = {**POWER, "unit": "kwh"}
    created = try_derive(client, plain, flows=[flow], csv={"content": CSV})
    changed = edit(client, socel, changed=[change("power", unit="kwh")])
    for response in (created, changed):
        assert response.status_code == 422
        assert response.json()["detail"].startswith("'kwh' is not one of the units")
    assert client.get(f"/logs/{socel}/socel").json()["flows"][1]["unit"] == "kWh"


def test_a_log_with_another_unit_opens_and_can_be_changed(
    client: TestClient, session: Session, socel: str
) -> None:
    with session.get_ocel(socel) as log:
        copy = deepcopy(log)
    with copy:
        copy.con.execute("UPDATE flows SET \"socel:unit\" = 'BTU'")
        ocel_id = session.add_ocel(copy, "other units")
    renamed = {"name": "power", "flow": {**POWER, "name": "grid", "unit": "BTU"}}
    assert edit(client, ocel_id, changed=[renamed]).status_code == 204
    assert names(client, ocel_id) == ["grid", "heat"]


def counts(client: TestClient, ocel_id: str) -> dict[str, int]:
    flows = client.get(f"/logs/{ocel_id}/socel").json()["flows"]
    return {flow["name"]: flow["quantities"] for flow in flows}


def test_counts_follow_edits_but_not_filters(
    client: TestClient, session: Session, socel: str
) -> None:
    more = {"csv": {"content": "event,object,flow,quantity\ne2,m1,power,-1\n"}}
    assert edit(client, socel, changed=[change("power", unit="Wh")], added=more).status_code == 204
    assert counts(client, socel) == {"heat": 1, "power": 3}

    keep(session, socel, "pack all parts")
    assert counts(client, socel) == {"heat": 1, "power": 3}


def test_an_unknown_log_is_not_found(client: TestClient) -> None:
    assert client.get("/logs/no/socel").status_code == 404
    assert edit(client, "no", removed=["x"]).status_code == 404

"""What an sOCEL's quantities add up to, as the Quantities page reads them."""

from typing import Any

import pytest
from conftest import edit
from fastapi.testclient import TestClient
from ocelescope import EventTypeFilter
from ocelescope_backend.app.internal.session import Session

from ocelescope_module_ocean.adapters import quantities

# The sOCEL of `socel`: power is consumed by milling at m1 (10, on 1 Jan) and m2
# (5.5, on 2 Jan); heat is produced by packing (2, on 2 Jan) at a dummy object.
INTERVAL = "object,flow,start,end,quantity\nm1,power,2026-01-01,2026-01-03,-4\n"


def get(client: TestClient, socel: str, path: str, **params: Any) -> Any:
    response = client.get(f"/logs/{socel}/quantities/{path}", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def keep(session: Session, ocel_id: str, *activities: str) -> None:
    session.set_filter(
        ocel_id, "test", [EventTypeFilter(event_types=list(activities), mode="include")]
    )


def test_every_flow_has_its_totals(client: TestClient, socel: str) -> None:
    totals = {row["flow"]["name"]: row for row in get(client, socel, "flows")}
    assert {name: row["quantities"] for name, row in totals.items()} == {"heat": 1, "power": 2}
    assert (totals["power"]["consumed"], totals["power"]["produced"]) == (-15.5, 0)
    assert totals["power"]["atDummies"] == 0
    assert (totals["heat"]["consumed"], totals["heat"]["produced"]) == (0, 2)
    assert totals["heat"]["atDummies"] == 2


def test_totals_follow_the_filters(client: TestClient, session: Session, socel: str) -> None:
    keep(session, socel, "pack all parts")
    totals = {row["flow"]["name"]: row for row in get(client, socel, "flows")}
    assert totals["power"]["quantities"] == 0
    assert totals["heat"]["quantities"] == 1
    assert get(client, socel, "cells", flow="power") == []


def test_cells_are_by_activity_and_object_type(client: TestClient, socel: str) -> None:
    assert get(client, socel, "cells", flow="power") == [
        {
            "activity": "mill part",
            "objectType": "machine",
            "isInterval": False,
            "isDummy": False,
            "quantities": 2,
            "consumed": -15.5,
            "produced": 0,
        }
    ]
    (heat,) = get(client, socel, "cells", flow="heat")
    assert (heat["objectType"], heat["isDummy"]) == ("Dummy Object", True)


@pytest.mark.parametrize(
    ("scope", "consumed"),
    [
        ({"object": "m1"}, -10),
        ({"objectType": "machine", "activity": "mill part"}, -15.5),
        ({"start": "2026-01-02T00:00:00"}, -5.5),
        ({"end": "2026-01-01T10:00:00"}, None),
        ({"start": "2026-01-01T10:00:00", "end": "2026-01-01T10:00:01"}, -10),
    ],
)
def test_a_scope_narrows_the_quantities(
    client: TestClient, socel: str, scope: dict[str, str], consumed: float | None
) -> None:
    cells = get(client, socel, "cells", flow="power", **scope)
    assert [cell["consumed"] for cell in cells] == ([] if consumed is None else [consumed])


def test_quantities_are_summed_per_period_and_series(client: TestClient, socel: str) -> None:
    series = get(client, socel, "time", flow="power", unit="day", by="object")
    assert (series["unit"], series["every"]) == ("day", 1)
    assert series["starts"] == ["2026-01-01T00:00:00", "2026-01-02T00:00:00"]
    assert series["periods"] == [
        {"start": "2026-01-01T00:00:00", "series": "m1", "consumed": -10, "produced": 0},
        {"start": "2026-01-02T00:00:00", "series": "m2", "consumed": -5.5, "produced": 0},
    ]


def test_every_period_is_given_also_one_without_quantities(client: TestClient, socel: str) -> None:
    series = get(client, socel, "time", flow="power", unit="hour")
    starts = series["starts"]
    # From 10:00 on 1 Jan to 10:00 on 2 Jan, both included.
    assert (starts[0], starts[-1], len(starts)) == (
        "2026-01-01T10:00:00",
        "2026-01-02T10:00:00",
        25,
    )
    assert len(series["periods"]) == 2
    assert get(client, socel, "time", flow="power", activity="pack all parts") == {
        "unit": "day",
        "every": 1,
        "starts": [],
        "periods": [],
    }


def test_the_unit_is_chosen_to_give_few_periods(client: TestClient, socel: str) -> None:
    # A day and two hours: hours give 26 periods.
    assert get(client, socel, "time", flow="power")["unit"] == "hour"
    assert get(client, socel, "time", flow="heat")["periods"][0]["produced"] == 2


def test_an_interval_is_spread_over_the_periods_it_lasts(client: TestClient, socel: str) -> None:
    assert edit(client, socel, added={"csv": {"content": INTERVAL}}).status_code == 204
    series = get(client, socel, "time", flow="power", unit="day", by="activity")
    # The interval ends at midnight, which does not start a period of its own.
    assert series["starts"][-1] == "2026-01-02T00:00:00"
    periods = series["periods"]
    interval = [
        (row["start"][:10], row["consumed"])
        for row in periods
        if row["series"] == "machine power interval"
    ]
    assert interval == [("2026-01-01", -2), ("2026-01-02", -2)]

    # The interval overlaps the second day, so it counts there.
    cells = get(client, socel, "cells", flow="power", start="2026-01-02T12:00:00")
    assert [cell["isInterval"] for cell in cells] == [True]


def test_the_smaller_series_are_summed_into_one(
    client: TestClient, socel: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(quantities, "MAX_SERIES", 1)
    periods = get(client, socel, "time", flow="power", unit="year", by="object")["periods"]
    assert [(row["series"], row["consumed"]) for row in periods] == [("m1", -10), (None, -5.5)]


def test_too_many_periods_are_refused(
    client: TestClient, socel: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(quantities, "MAX_PERIODS", 10)
    response = client.get(
        f"/logs/{socel}/quantities/time", params={"flow": "power", "unit": "hour"}
    )
    assert response.status_code == 422
    assert get(client, socel, "time", flow="power", unit="day")["periods"]


def test_rows_come_in_order_a_page_at_a_time(client: TestClient, socel: str) -> None:
    first = get(client, socel, "rows", flow="power", pageSize=1)
    assert first["total"] == 2
    assert [(row["event"], row["object"], row["quantity"]) for row in first["rows"]] == [
        ("e1", "m1", -10)
    ]
    (second,) = get(client, socel, "rows", flow="power", pageSize=1, page=2)["rows"]
    assert (second["event"], second["time"]) == ("e2", "2026-01-02T10:00:00")
    (heat,) = get(client, socel, "rows", flow="heat")["rows"]
    assert (heat["isDummy"], heat["objectType"]) == (True, "Dummy Object")


def test_an_unknown_flow_or_log_is_not_found(client: TestClient, socel: str) -> None:
    assert client.get(f"/logs/{socel}/quantities/cells", params={"flow": "x"}).status_code == 404
    assert client.get("/logs/none/quantities/flows").status_code == 404


def test_a_plain_log_has_no_quantities(client: TestClient, plain: str) -> None:
    assert client.get(f"/logs/{plain}/quantities/flows").status_code == 422

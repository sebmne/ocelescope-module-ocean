import shutil
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any

import polars as pl
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from httpx import Response
from ocelescope import OCEL
from ocelescope_backend.app.dependencies import get_session
from ocelescope_backend.app.internal.session import Session
from ocelescope_backend.app.modules.loader import build_module

from ocelescope_module_ocean.module import Ocean

POWER = {"name": "power", "type": "energy.electricity", "unit": "kWh"}
HEAT = {"name": "heat", "type": "energy", "unit": "kWh"}
CSV = """event,object,flow,quantity
e1,m1,power,-10
e2,m2,power,-5.5
e3,,heat,2
"""

type Quantity = tuple[str, str, float]


def example_log() -> OCEL:
    """Parts are milled at machines, with an operator (e2 at two machines), and
    then packed together without a resource."""
    return OCEL.from_frames(
        events=pl.DataFrame(
            {
                "ocel:eid": ["e1", "e2", "e3"],
                "ocel:activity": ["mill part", "mill part", "pack all parts"],
                "ocel:timestamp": [
                    datetime(2026, 1, 1, 10, tzinfo=UTC),
                    datetime(2026, 1, 2, 10, tzinfo=UTC),
                    datetime(2026, 1, 2, 12, tzinfo=UTC),
                ],
                "energy": [2.0, 3.0, 4.0],
                "balance": [1.0, -1.0, None],
                "note": ["x", None, None],
            }
        ),
        objects=pl.DataFrame(
            {
                "ocel:oid": ["m1", "m2", "op1", "p1", "p2"],
                "ocel:type": ["machine", "machine", "operator", "part", "part"],
            }
        ),
        relations=pl.DataFrame(
            {
                "ocel:eid": ["e1", "e1", "e1", "e2", "e2", "e2", "e2", "e3", "e3"],
                "ocel:oid": ["m1", "m1", "p1", "m2", "m1", "op1", "p2", "p1", "p2"],
                "ocel:qualifier": ["at", "in", "x", "at", "near", "by", "x", "x", "x"],
            }
        ),
    )


@pytest.fixture
def session() -> Iterator[Session]:
    session = Session()
    yield session
    for ocel_id in list(session.ocels):
        session.delete_ocel(ocel_id)
    Session.sessions.pop(session.id, None)
    shutil.rmtree(session._ocel_dir, ignore_errors=True)  # pyright: ignore[reportPrivateUsage]


@pytest.fixture
def app(session: Session) -> FastAPI:
    """The module as the host mounts it, with every request in `session`."""
    app = build_module(Ocean).create_app()
    app.dependency_overrides[get_session] = lambda: session
    return app


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    with TestClient(app) as client:
        yield client


@pytest.fixture
def plain(session: Session) -> str:
    """The id of a plain OCEL."""
    return session.add_ocel(example_log(), "plant")


@pytest.fixture
def socel(client: TestClient, plain: str) -> str:
    """The id of the plain log made into an sOCEL; heat comes from a dummy object."""
    return derive(
        client,
        plain,
        classes=resources("machine"),
        flows=[POWER, HEAT],
        csv={"content": CSV},
    )


def try_derive(
    client: TestClient, ocel_id: str, *, classes: dict[str, Any] | None = None, **added: Any
) -> Response:
    body = {"name": "sOCEL", "classes": classes or {}, "added": added}
    return client.post(f"/logs/{ocel_id}/derivations", json=body)


def resources(*types: str) -> dict[str, dict[str, str]]:
    """Classes that make these object types, and no others, process resources."""
    return {"objects": dict.fromkeys(types, "pr")}


def derive(client: TestClient, ocel_id: str, **added: Any) -> str:
    response = try_derive(client, ocel_id, **added)
    assert response.status_code == 201, response.text
    return response.json()["ocelId"]


def edit(client: TestClient, ocel_id: str, **edits: Any) -> Response:
    return client.patch(f"/logs/{ocel_id}/socel", json=edits)


def query(session: Session, ocel_id: str, sql: str) -> list[tuple[Any, ...]]:
    """Read from the original log."""
    with session.get_ocel(ocel_id, use_original=True) as log:
        return log.sql(sql).fetchall()


def quantities(session: Session, ocel_id: str, flow: str) -> list[Quantity]:
    """(event, object, quantity) of a flow."""
    rows = query(
        session,
        ocel_id,
        'SELECT "socel:flow", "ocel:eid", "ocel:oid", "socel:quantity" '
        "FROM flow_quantities ORDER BY ALL",
    )
    return [(event, origin, quantity) for name, event, origin, quantity in rows if name == flow]


def relations(session: Session, ocel_id: str, qualifier: str) -> list[tuple[str, str]]:
    """(event, object) related with the qualifier."""
    rows = query(
        session,
        ocel_id,
        'SELECT "ocel:qualifier", "ocel:eid", "ocel:oid" FROM e2o ORDER BY ALL',
    )
    return [(event, object) for name, event, object in rows if name == qualifier]

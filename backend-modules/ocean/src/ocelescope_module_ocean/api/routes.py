"""Making sOCELs out of OCELs, and changing them."""

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from ocelescope_backend.app.dependencies import ApiOcel, ApiSession, ocel_as

from ocelescope_module_ocean.adapters.csv_file import csv_flows, csv_preview
from ocelescope_module_ocean.adapters.extension import SOCEL
from ocelescope_module_ocean.adapters.log_draft import copy_of, edit_original
from ocelescope_module_ocean.adapters.quantities import Quantities
from ocelescope_module_ocean.api.schemas import (
    Cell,
    CheckResult,
    Classes,
    CreatedLog,
    CsvContent,
    CsvFlow,
    CsvFlowColumn,
    CsvPreview,
    DeriveSocelRequest,
    EditSocelRequest,
    FlowTotals,
    RowPage,
    SavedFlow,
    Socel,
    Taxonomies,
    TaxonomyNode,
    TimeSeries,
    Unit,
)
from ocelescope_module_ocean.domain.quantities import Scope, SeriesKey, TimeUnit
from ocelescope_module_ocean.domain.taxonomy import (
    EVENT_TAXONOMY,
    FLOW_TAXONOMY,
    OBJECT_TAXONOMY,
    PROCESS_RESOURCE,
)
from ocelescope_module_ocean.domain.units import UNITS
from ocelescope_module_ocean.services import editing

router = APIRouter(tags=["OCEAn"])

type ApiSocel = Annotated[SOCEL, Depends(ocel_as(SOCEL))]


@router.get("/taxonomies", operation_id="getTaxonomies")
def taxonomies() -> Taxonomies:
    """The classes activities and object types can have, and the types of flows."""
    return Taxonomies(
        events=tuple(TaxonomyNode.from_domain(node) for node in EVENT_TAXONOMY.roots),
        objects=tuple(TaxonomyNode.from_domain(node) for node in OBJECT_TAXONOMY.roots),
        flows=tuple(TaxonomyNode.from_domain(node) for node in FLOW_TAXONOMY.roots),
        resource=PROCESS_RESOURCE,
    )


@router.get("/units", operation_id="getUnits")
def units() -> tuple[Unit, ...]:
    """The units a flow can be given, in the order to offer them."""
    return tuple(Unit.model_validate(unit) for unit in UNITS)


@router.get("/logs/{ocel_id}/socel", operation_id="getSocel", name="socel")
def get_socel(socel: ApiSocel) -> Socel:
    """The sOCEL's classes, and its flows by name with what is stored for them."""
    counts, activities = socel.quantity_counts(), socel.flow_activities()
    return Socel(
        classes=Classes.model_validate(socel.classes()),
        flows=tuple(
            SavedFlow(
                name=flow.name,
                type=flow.type,
                unit=flow.unit,
                quantities=counts.get(flow.name, 0),
                activities=tuple(activities.get(flow.name, ())),
            )
            for flow in socel.flows()
        ),
    )


@router.patch("/logs/{ocel_id}/socel", operation_id="editSocel", status_code=204)
def edit_socel(ocel_id: str, body: EditSocelRequest, session: ApiSession) -> None:
    """Change the original sOCEL itself."""
    with edit_original(session, ocel_id) as draft:
        editing.edit_socel(draft, body.to_domain())


@router.post("/logs/{ocel_id}/derivations", operation_id="deriveSocel", status_code=201)
def derive_socel(
    ocel_id: str,
    body: DeriveSocelRequest,
    ocel: ApiOcel,
    session: ApiSession,
    request: Request,
    response: Response,
) -> CreatedLog:
    """Save the OCEL, as currently filtered, with classes and flows as a new sOCEL."""
    with copy_of(ocel, session, ocel_id) as draft:
        created = editing.derive_socel(
            draft, body.name, body.classes.to_domain(), body.added.to_domain()
        )
    response.headers["Location"] = str(request.url_for("socel", ocel_id=created))
    return CreatedLog(ocel_id=created)


@router.post("/logs/{ocel_id}/check", operation_id="checkSocel")
def check_socel(
    ocel_id: str, body: EditSocelRequest, ocel: ApiOcel, session: ApiSession
) -> CheckResult:
    """Try edits out on the log, an OCEL or an sOCEL, without saving anything."""
    with copy_of(ocel, session, ocel_id) as draft:
        return CheckResult.model_validate(editing.check(draft, body.to_domain()))


@router.post("/csv-preview", operation_id="previewCsv")
def preview_csv(body: CsvContent) -> CsvPreview:
    """The columns of a CSV file, and its first rows."""
    return CsvPreview.model_validate(csv_preview(body.content))


@router.post("/csv-flows", operation_id="readCsvFlows")
def read_csv_flows(body: CsvFlowColumn) -> tuple[CsvFlow, ...]:
    """The flows that a column of a CSV file names."""
    return tuple(CsvFlow.model_validate(flow) for flow in csv_flows(body.content, body.column))


def scope(
    flow: str,
    activity: str | None = None,
    object_type: Annotated[str | None, Query(alias="objectType")] = None,
    object_id: Annotated[str | None, Query(alias="object")] = None,
    start: datetime | None = None,
    end: datetime | None = None,
) -> Scope:
    """The quantities of a flow, of the activity, object type and object if given,
    and of events within [start, end)."""
    return Scope(flow, activity, object_type, object_id, start, end)


type ApiScope = Annotated[Scope, Depends(scope)]


@router.get("/logs/{ocel_id}/quantities/flows", operation_id="getFlowTotals")
def flow_totals(socel: ApiSocel) -> tuple[FlowTotals, ...]:
    """Every flow with the sums of its quantities in the log as it is filtered."""
    return tuple(FlowTotals.model_validate(totals) for totals in Quantities(socel).flow_totals())


@router.get("/logs/{ocel_id}/quantities/cells", operation_id="getQuantityCells")
def quantity_cells(socel: ApiSocel, scope: ApiScope) -> tuple[Cell, ...]:
    """The scope's quantities by activity and object type."""
    return tuple(Cell.model_validate(cell) for cell in Quantities(socel).cells(scope))


@router.get("/logs/{ocel_id}/quantities/time", operation_id="getQuantityTime")
def quantity_time(
    socel: ApiSocel,
    scope: ApiScope,
    by: SeriesKey = "activity",
    unit: TimeUnit | None = None,
    every: Annotated[int, Query(ge=1)] = 1,
) -> TimeSeries:
    """The scope's quantities per period, by activity, object type or object. Without
    a unit, the shortest one that gives at most 120 periods is taken; at most
    1000 periods are given. An interval's quantity is spread over the
    periods it lasts."""
    return TimeSeries.model_validate(Quantities(socel).time_series(scope, by, unit, every))


@router.get("/logs/{ocel_id}/quantities/rows", operation_id="getQuantityRows")
def quantity_rows(
    socel: ApiSocel,
    scope: ApiScope,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(alias="pageSize", ge=1, le=500)] = 50,
) -> RowPage:
    """The scope's quantities in the order of their events' time, a page at a time."""
    return RowPage.model_validate(Quantities(socel).rows(scope, page, page_size))

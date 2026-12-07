"""Making sOCELs out of OCELs, and changing them."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from ocelescope_backend.app.dependencies import ApiOcel, ApiSession, ocel_as

from ocelescope_module_ocean.adapters.csv_file import csv_flows, csv_preview
from ocelescope_module_ocean.adapters.extension import SOCEL
from ocelescope_module_ocean.adapters.log_draft import copy_of, edit_original
from ocelescope_module_ocean.api.schemas import (
    CheckResult,
    Classes,
    CreatedLog,
    CsvContent,
    CsvFlow,
    CsvFlowColumn,
    CsvPreview,
    DeriveSocelRequest,
    EditSocelRequest,
    SavedFlow,
    Socel,
    Taxonomies,
    TaxonomyNode,
    Unit,
)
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

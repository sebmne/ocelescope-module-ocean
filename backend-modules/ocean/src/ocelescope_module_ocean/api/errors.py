"""How domain errors are answered over HTTP."""

from math import isfinite

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from ocelescope_module_ocean.domain.errors import (
    ConflictError,
    InvalidInputError,
    NotFoundError,
)

_STATUS: dict[type[Exception], int] = {
    NotFoundError: 404,
    ConflictError: 409,
    InvalidInputError: 422,
}


def register_error_handlers(app: FastAPI) -> None:
    for error_type, status in _STATUS.items():

        def handle(_: Request, error: Exception, status: int = status) -> JSONResponse:
            return JSONResponse(status_code=status, content={"detail": str(error)})

        app.add_exception_handler(error_type, handle)

    @app.exception_handler(RequestValidationError)
    def _(request: Request, error: RequestValidationError) -> JSONResponse:
        # The error repeats the input; an infinite number in it is no valid JSON.
        content = jsonable_encoder(
            {"detail": error.errors()},
            custom_encoder={float: lambda value: value if isfinite(value) else str(value)},
        )
        return JSONResponse(status_code=422, content=content)

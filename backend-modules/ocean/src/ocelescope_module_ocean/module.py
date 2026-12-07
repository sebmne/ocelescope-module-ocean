from typing import ClassVar

from fastapi import FastAPI
from ocelescope import OCEL
from ocelescope_backend.app.modules import Module, ModuleMeta
from packaging.version import Version

from ocelescope_module_ocean.adapters.extension import SOCEL
from ocelescope_module_ocean.api.errors import register_error_handlers
from ocelescope_module_ocean.api.routes import router


class Ocean(Module):
    # Mounted at /modules/ocean/v1. The frontend's `generate:api` script uses this key.
    meta = ModuleMeta(key="ocean", version=Version("1.0"))
    # How the host recognizes sOCELs among the logs.
    extensions: ClassVar[list[type[OCEL]]] = [SOCEL]

    def create_app(self) -> FastAPI:
        app = FastAPI(title="OCEAn", version=str(self.meta.version), docs_url=None, redoc_url=None)
        register_error_handlers(app)
        app.include_router(router)
        return app

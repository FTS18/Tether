import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.api import (
    routes_auto_controls,
    routes_extras,
    routes_health,
    routes_profiles,
    routes_sessions,
    routes_stream,
    ws_controller,
    ws_host,
)
from app.config import Settings
from app.core.errors import TetherError
from app.core.logging import configure_logging, new_trace_id, trace_id_var
from app.services.runtime import HostRuntime

logger = logging.getLogger(__name__)


def create_app(settings: Settings | None = None) -> FastAPI:
    resolved_settings = settings or Settings()
    configure_logging(resolved_settings.log_level)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        runtime = HostRuntime(resolved_settings)
        app.state.runtime = runtime
        runtime.start_background_tasks()
        scheme = "https" if resolved_settings.tls_enabled else "http"
        logger.info(
            "Tether host ready on %s://%s:%d (driver=%s, available=%s)",
            scheme,
            runtime.lan_ips[0],
            resolved_settings.port,
            runtime.driver_factory.status.kind,
            runtime.driver_factory.status.available,
        )
        try:
            yield
        finally:
            await runtime.stop()

    app = FastAPI(title="Tether Host", version="0.1.0", lifespan=lifespan)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=resolved_settings.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def attach_trace_id(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        incoming = request.headers.get("x-trace-id")
        token = trace_id_var.set(incoming or new_trace_id())
        try:
            response = await call_next(request)
            response.headers["x-trace-id"] = trace_id_var.get()
            return response
        finally:
            trace_id_var.reset(token)

    @app.exception_handler(TetherError)
    async def handle_domain_error(_request: Request, exc: TetherError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={"error": {"code": exc.code, "message": exc.message}},
        )

    app.include_router(routes_health.router)
    app.include_router(routes_profiles.router)
    app.include_router(routes_sessions.router)
    app.include_router(routes_stream.router)
    app.include_router(routes_extras.router)
    app.include_router(routes_auto_controls.router)
    app.include_router(ws_host.router)
    app.include_router(ws_controller.router)

    static_dir: Path = resolved_settings.static_dir
    if static_dir.exists() and (static_dir / "index.html").exists():
        assets_dir = static_dir / "assets"
        if assets_dir.exists():
            app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        async def serve_spa(full_path: str) -> FileResponse:
            no_cache_headers = {
                "Cache-Control": "no-cache, no-store, must-revalidate",
                "Pragma": "no-cache",
            }
            candidate = (static_dir / full_path).resolve()
            if (
                full_path
                and candidate.is_file()
                and static_dir.resolve() in candidate.parents
            ):
                headers = (
                    no_cache_headers
                    if candidate.name in {"index.html", "sw.js", "manifest.webmanifest"}
                    else None
                )
                return FileResponse(candidate, headers=headers)
            return FileResponse(static_dir / "index.html", headers=no_cache_headers)

    return app


app = create_app()

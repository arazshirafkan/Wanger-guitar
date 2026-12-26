import logging
import threading
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from typing import Any

from fastapi import APIRouter, FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy import text
from starlette.types import Receive, Scope, Send

from . import __version__
from .config import get_settings
from .deps import Conf, Db
from .routes import ai, auth, community, jobs, practice, projects
from .worker import loop, stems_available, transcode_available

log = logging.getLogger("wanger")

# Everything is served from this origin. Workers and worklets are files; WASM encoders need wasm-unsafe-eval.
CSP = (
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; "
    "img-src 'self' blob: data:; media-src 'self' blob:; worker-src 'self' blob:; font-src 'self'; "
    "connect-src 'self' http://localhost:* http://127.0.0.1:* https:; "
    "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'"
)


class WebGZip(GZipMiddleware):
    """Compress the web app but leave the API alone: audio gains nothing and replies carry private data."""

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and not scope["path"].startswith("/api"):
            await super().__call__(scope, receive, send)
        else:
            await self.app(scope, receive, send)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    stop = threading.Event()
    threads = [
        threading.Thread(target=loop, args=(stop,), daemon=True) for _ in range(get_settings().worker_threads)
    ]
    for t in threads:
        t.start()
    yield
    stop.set()
    for t in threads:
        t.join(timeout=5)


def create_app() -> FastAPI:
    conf = get_settings()
    app = FastAPI(
        title="Wanger Guitar API",
        version=__version__,
        lifespan=lifespan,
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
        redoc_url=None,
    )

    @app.middleware("http")
    async def guard(request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
        # Cookies are SameSite=Lax; this header adds a second barrier because a cross-site form cannot send it
        # and a cross-site script needs a CORS preflight that only the configured origins pass.
        if (
            request.url.path.startswith("/api")
            and request.method not in ("GET", "HEAD", "OPTIONS")
            and request.headers.get("x-wanger") != "1"
        ):
            return JSONResponse({"detail": "missing-header"}, 403)
        r = await call_next(request)
        r.headers["X-Content-Type-Options"] = "nosniff"
        r.headers["Referrer-Policy"] = "same-origin"
        if request.url.path != "/api/docs":
            r.headers["Content-Security-Policy"] = CSP
        r.headers["Permissions-Policy"] = "microphone=(self), camera=(), geolocation=()"
        if conf.secure_cookies:
            r.headers["Strict-Transport-Security"] = "max-age=31536000"
        if request.url.path.startswith("/api"):
            r.headers.setdefault("Cache-Control", "no-store")
        return r

    app.add_middleware(WebGZip, minimum_size=1000)
    if conf.allowed_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=conf.allowed_origins,
            allow_credentials=True,
            allow_methods=["GET", "POST", "PUT", "DELETE"],
            allow_headers=["Content-Type", "X-Wanger"],
        )

    @app.exception_handler(RequestValidationError)
    async def invalid(_: Request, e: RequestValidationError) -> JSONResponse:
        # say which fields, but never echo the input back: it may hold a password
        return JSONResponse(
            {"detail": "invalid", "fields": [".".join(str(x) for x in err["loc"]) for err in e.errors()]}, 422
        )

    api = APIRouter(prefix="/api")

    @api.get("/meta", tags=["server"])
    def meta(conf: Conf) -> dict[str, Any]:
        return {
            "version": __version__,
            "registration": conf.registration,
            "stems": conf.stems_model if stems_available() else None,
            "transcode": transcode_available(),
            "ai": bool(conf.ai_base_url and conf.ai_model),
            "mail": conf.mail_enabled,
            "operator": conf.operator_name,
            "contact": conf.operator_contact,
            "maxUploadBytes": conf.max_upload_bytes,
        }

    @api.get("/health", tags=["server"])
    def health(db: Db) -> dict[str, str]:
        db.execute(text("select 1"))
        return {"status": "ok"}

    for r in (auth, projects, practice, community, jobs, ai):
        api.include_router(r.router)
    app.include_router(api)

    if conf.web_dir:
        root = conf.web_dir.resolve()

        @app.get("/{path:path}", include_in_schema=False)
        def web(path: str) -> Response:
            f = (root / path).resolve()
            if path.startswith("api/"):
                return JSONResponse({"detail": "not-found"}, 404)
            if path and f.is_file() and f.is_relative_to(root):
                hashed = path.startswith("assets/")
                return FileResponse(
                    f,
                    headers={
                        "Cache-Control": "public, max-age=31536000, immutable" if hashed else "no-cache"
                    },
                )
            return FileResponse(root / "index.html", headers={"Cache-Control": "no-cache"})

    return app

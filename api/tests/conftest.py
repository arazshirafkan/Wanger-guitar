import io
import os
import struct
from collections.abc import Iterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import text

from wanger import config, db

ROOT = Path(__file__).parent.parent
H = {"X-Wanger": "1"}


@pytest.fixture
def env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """A database built by the real migrations: SQLite by default, WANGER_TEST_DATABASE_URL for PostgreSQL."""
    url = os.environ.get("WANGER_TEST_DATABASE_URL") or f"sqlite:///{tmp_path}/t.db"
    for k, v in {
        "DATABASE_URL": url,
        "STORAGE_DIR": str(tmp_path / "files"),
        "SECURE_COOKIES": "false",
        "WORKER_THREADS": "0",
        "LOGIN_ATTEMPTS_PER_MINUTE": "50",
        "USER_QUOTA_BYTES": "1000000",
        "MAX_UPLOAD_BYTES": "600000",
        "KEEP_REVISIONS": "3",
    }.items():
        monkeypatch.setenv(f"WANGER_{k}", v)
    for f in (config.get_settings, db.get_engine, db.session_factory):
        f.cache_clear()
    if url.startswith("postgresql"):
        with db.get_engine().begin() as c:
            c.execute(text("drop schema public cascade"))
            c.execute(text("create schema public"))
    command.upgrade(Config(ROOT / "alembic.ini"), "head")
    yield
    db.get_engine().dispose()
    for f in (config.get_settings, db.get_engine, db.session_factory):
        f.cache_clear()


@pytest.fixture
def app(env: None):  # type: ignore[no-untyped-def]
    from wanger.main import create_app

    return create_app()


@pytest.fixture
def anon(app) -> Iterator[TestClient]:  # type: ignore[no-untyped-def]
    with TestClient(app, headers=H) as c:
        yield c


def signup(app, email: str) -> TestClient:  # type: ignore[no-untyped-def]
    c = TestClient(app, headers=H)
    r = c.post("/api/auth/register", json={"email": email, "password": "correct horse", "name": email[0]})
    assert r.status_code == 201, r.text
    return c


@pytest.fixture
def ann(app) -> TestClient:  # type: ignore[no-untyped-def]
    return signup(app, "ann@example.com")


@pytest.fixture
def bob(app) -> TestClient:  # type: ignore[no-untyped-def]
    return signup(app, "bob@example.com")


def wav(n: int = 4000, value: int = 1000) -> bytes:
    b = io.BytesIO()
    b.write(b"RIFF" + struct.pack("<I", 36 + n * 2) + b"WAVEfmt ")
    b.write(struct.pack("<IHHIIHH", 16, 1, 1, 8000, 16000, 2, 16))
    b.write(b"data" + struct.pack("<I", n * 2))
    b.write(b"".join(struct.pack("<h", value if i % 40 < 20 else -value) for i in range(n)))
    return b.getvalue()


def doc(pid: str, *assets: str) -> dict[str, object]:
    return {
        "formatVersion": 2,
        "id": pid,
        "name": "x",
        "tracks": [{"id": "t", "regions": [{"assetId": a} for a in assets], "takes": []}],
    }


def put(c: TestClient, pid: str, base: int, *assets: str, name: str = "Song"):  # type: ignore[no-untyped-def]
    return c.put(
        f"/api/projects/{pid}", json={"name": name, "baseRevision": base, "document": doc(pid, *assets)}
    )

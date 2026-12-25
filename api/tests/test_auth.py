from datetime import timedelta

from sqlalchemy import select

from wanger.db import session_factory
from wanger.models import User, UserSession, now

from .conftest import put, signup, wav

CRED = {"email": "ann@example.com", "password": "correct horse"}


def test_register_login_logout(anon):
    assert anon.get("/api/auth/me").json() is None
    r = anon.post("/api/auth/register", json={**CRED, "email": "Ann@Example.com", "name": " Ann "})
    assert r.status_code == 201
    assert r.json()["name"] == "Ann" and r.json()["email"] == "ann@example.com"
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=lax" in cookie
    assert anon.post("/api/auth/register", json=CRED).json()["detail"] == "email-taken"
    assert anon.post("/api/auth/logout").status_code == 204
    assert anon.get("/api/auth/me").json() is None
    assert anon.post("/api/auth/login", json={**CRED, "password": "wrong"}).status_code == 401
    assert anon.post("/api/auth/login", json={**CRED, "email": "no@example.com"}).json() == {
        "detail": "invalid-credentials"
    }
    assert anon.post("/api/auth/login", json=CRED).status_code == 200


def test_secrets_are_not_stored_in_the_clear(ann):
    with session_factory()() as db:
        assert db.scalar(select(User)).password_hash.startswith("$argon2id$")
        assert ann.cookies["wanger_session"].encode() not in db.scalar(select(UserSession)).token_hash


def test_weak_and_invalid_input_is_refused_without_echo(anon):
    r = anon.post("/api/auth/register", json={"email": "a@example.com", "password": "short1"})
    assert (r.status_code, r.json()["detail"]) == (422, "weak-password")
    r = anon.post("/api/auth/register", json={"email": "nope", "password": "my secret value"})
    assert r.status_code == 422 and "my secret value" not in r.text


def test_expired_session_is_refused(ann):
    with session_factory()() as db:
        db.scalar(select(UserSession)).expires_at = now() - timedelta(seconds=1)
        db.commit()
    assert ann.get("/api/projects").status_code == 401


def test_state_changes_need_the_custom_header(app, ann):
    r = ann.post("/api/auth/logout", headers={"X-Wanger": ""})
    assert r.status_code == 403
    assert ann.get("/api/auth/me").json() is not None


def test_login_is_rate_limited(anon, monkeypatch):
    from wanger import config

    monkeypatch.setenv("WANGER_LOGIN_ATTEMPTS_PER_MINUTE", "3")
    config.get_settings.cache_clear()
    codes = [anon.post("/api/auth/login", json=CRED).status_code for _ in range(5)]
    assert codes == [401, 401, 401, 429, 429]


def test_registration_can_be_closed(anon, monkeypatch):
    from wanger import config

    monkeypatch.setenv("WANGER_REGISTRATION", "false")
    config.get_settings.cache_clear()
    assert anon.post("/api/auth/register", json=CRED).status_code == 403


def test_export_and_delete_account(app, ann, tmp_path):
    ann.put("/api/assets/asset-0001?name=take", content=wav())
    put(ann, "project-1", 0, "asset-0001")
    x = ann.get("/api/auth/me/export").json()
    assert x["projects"][0]["document"]["tracks"] and x["recordings"][0]["name"] == "take"
    assert "password" not in str(x)
    assert any(p.is_file() for p in (tmp_path / "files").rglob("*"))
    assert ann.delete("/api/auth/me").status_code == 204
    assert not any(p.is_file() for p in (tmp_path / "files").rglob("*"))
    assert ann.get("/api/projects").status_code == 401
    again = signup(app, "ann@example.com")
    assert again.get("/api/projects").json() == []


def test_security_headers_and_meta(anon):
    r = anon.get("/api/meta")
    assert r.json()["version"] and r.json()["ai"] is False
    assert r.headers["x-content-type-options"] == "nosniff"
    assert "frame-ancestors 'none'" in r.headers["content-security-policy"]
    assert anon.get("/api/health").json() == {"status": "ok"}

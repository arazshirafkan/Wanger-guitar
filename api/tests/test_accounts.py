import re
from email.message import EmailMessage

import pytest
from fastapi.testclient import TestClient

from wanger import config, mail
from wanger.routes import community

from .conftest import H, signup

PRESET = {
    "name": "Loud",
    "category": "mine",
    "target": "guitar",
    "effects": [{"type": "reverb", "params": {"mix": 3}}],
}


@pytest.fixture
def outbox(env: None, monkeypatch: pytest.MonkeyPatch) -> list[EmailMessage]:
    """A stand-in for the SMTP connection; everything up to it is the real code."""
    sent: list[EmailMessage] = []

    class Smtp:
        def __init__(self, *_: object, **__: object) -> None: ...
        def __enter__(self) -> "Smtp":
            return self

        def __exit__(self, *_: object) -> None: ...
        def starttls(self, **_: object) -> None: ...
        def send_message(self, m: EmailMessage) -> None:
            sent.append(m)

    monkeypatch.setattr(mail.smtplib, "SMTP", Smtp)
    for k, v in {
        "SMTP_HOST": "mail.test",
        "MAIL_FROM": "app@example.com",
        "PUBLIC_URL": "https://app.example/",
        "ADMIN_EMAILS": '["Ann@example.com"]',
    }.items():
        monkeypatch.setenv(f"WANGER_{k}", v)
    config.get_settings.cache_clear()
    return sent


def link(m: EmailMessage, purpose: str) -> str:
    found = re.search(rf"https://app\.example/account/{purpose}#(\S+)", m.get_content())
    assert found
    return found[1]


def test_reset_replaces_the_password_and_ends_every_session(outbox, app) -> None:  # type: ignore[no-untyped-def]
    ann = signup(app, "ann@example.com")
    c = TestClient(app, headers=H)
    outbox.clear()
    assert c.post("/api/auth/forgot", json={"email": "nobody@example.com"}).status_code == 204
    assert outbox == []
    assert c.post("/api/auth/forgot", json={"email": "ANN@example.com", "lang": "fa"}).status_code == 204
    assert outbox[0]["To"] == "ann@example.com"
    first = link(outbox[0], "reset")
    c.post("/api/auth/forgot", json={"email": "ann@example.com"})
    token = link(outbox[1], "reset")

    def use(t: str, p: str) -> int:
        return c.post("/api/auth/reset", json={"token": t, "password": p}).status_code

    assert use(first, "a brand new one") == 400  # replaced by the newer link
    assert use(token, "short") == 422
    assert use(token, "a brand new one") == 200  # a refused password did not burn the link
    assert use(token, "yet another one") == 400  # works once
    assert ann.get("/api/auth/me").json() is None
    me = c.get("/api/auth/me").json()
    assert me["verified"] is True
    fresh = TestClient(app, headers=H)
    login = {"email": "ann@example.com", "password": "correct horse"}
    assert fresh.post("/api/auth/login", json=login).status_code == 401
    assert fresh.post("/api/auth/login", json=login | {"password": "a brand new one"}).status_code == 200


def test_mail_is_limited_without_revealing_accounts(outbox, app) -> None:  # type: ignore[no-untyped-def]
    signup(app, "ann@example.com")
    outbox.clear()
    c = TestClient(app, headers=H)
    for _ in range(6):
        assert c.post("/api/auth/forgot", json={"email": "ann@example.com"}).status_code == 204
    assert len(outbox) == 3


def test_links_expire_and_do_not_mix_purposes(outbox, app) -> None:  # type: ignore[no-untyped-def]
    from sqlalchemy import update

    from wanger.db import session_factory
    from wanger.models import EmailToken, now

    ann = signup(app, "ann@example.com")
    token = link(outbox[0], "verify")
    r = ann.post("/api/auth/reset", json={"token": token, "password": "a brand new one"})
    assert r.status_code == 400
    with session_factory()() as s:
        s.execute(update(EmailToken).values(expires_at=now()))
        s.commit()
    assert ann.post("/api/auth/verify", json={"token": token}).status_code == 400
    assert ann.post("/api/auth/verify/send", json={}).status_code == 204
    assert ann.post("/api/auth/verify", json={"token": link(outbox[1], "verify")}).status_code == 204
    assert ann.get("/api/auth/me").json()["verified"] is True


def test_change_password(app, ann: TestClient) -> None:  # type: ignore[no-untyped-def]
    other = TestClient(app, headers=H)
    other.post("/api/auth/login", json={"email": "ann@example.com", "password": "correct horse"})
    body = {"current": "wrong", "password": "a brand new one"}
    assert ann.put("/api/auth/password", json=body).status_code == 403
    assert ann.put("/api/auth/password", json=body | {"current": "correct horse"}).status_code == 200
    assert ann.get("/api/auth/me").json()["email"] == "ann@example.com"
    assert other.get("/api/auth/me").json() is None


def test_without_mail_the_server_says_so(app, anon: TestClient, ann: TestClient) -> None:  # type: ignore[no-untyped-def]
    assert anon.get("/api/meta").json()["mail"] is False
    assert anon.post("/api/auth/forgot", json={"email": "ann@example.com"}).status_code == 503


def test_moderation(outbox, app, monkeypatch: pytest.MonkeyPatch) -> None:  # type: ignore[no-untyped-def]
    monkeypatch.setattr(community, "HIDE_AFTER", 1)
    ann = signup(app, "ann@example.com")
    assert ann.get("/api/community/moderation").status_code == 403  # listed but not confirmed
    ann.post("/api/auth/verify", json={"token": link(outbox[0], "verify")})
    assert ann.get("/api/auth/me").json()["admin"] is True
    bob = signup(app, "bob@example.com")
    pid = bob.post("/api/community/presets", json=PRESET).json()["id"]
    cat = signup(app, "cat@example.com")
    cat.post(f"/api/community/presets/{pid}/report", json={"reason": "spam"})
    assert cat.get("/api/community/presets").json() == []
    assert cat.get("/api/community/moderation").status_code == 403
    assert cat.post(f"/api/community/moderation/{pid}/approve").status_code == 403
    assert cat.delete(f"/api/community/moderation/{pid}").status_code == 403
    [row] = ann.get("/api/community/moderation").json()
    assert (row["hidden"], row["reports"], row["author"]) == (True, {"spam": 1}, "b")
    assert ann.post(f"/api/community/moderation/{pid}/approve").status_code == 204
    assert len(cat.get("/api/community/presets").json()) == 1
    assert ann.get("/api/community/moderation").json() == []
    assert ann.delete(f"/api/community/moderation/{pid}").status_code == 204
    assert cat.get("/api/community/presets").json() == []

import os
import subprocess

import httpx
import pytest

from wanger import config, worker
from wanger.db import session_factory
from wanger.models import AiRequest, Job

from .conftest import signup, wav


def test_practice_sync_merges_two_devices(ann, bob):
    s = lambda i: {"id": f"s{i}", "seconds": i}  # noqa: E731
    goal = {"id": "g1", "doneAt": None}
    ann.post("/api/practice/sync", json={"sessions": [s(1)], "goals": [goal]})
    r = ann.post("/api/practice/sync", json={"sessions": [s(2)], "goals": [{**goal, "doneAt": 5}]}).json()
    assert {x["id"] for x in r["sessions"]} == {"s1", "s2"}
    # a device that has not heard yet cannot un-complete the goal
    r = ann.post("/api/practice/sync", json={"goals": [goal]}).json()
    assert r["goals"][0]["doneAt"] == 5
    assert bob.post("/api/practice/sync", json={}).json()["sessions"] == []
    assert ann.delete("/api/practice").status_code == 204
    assert ann.post("/api/practice/sync", json={}).json()["sessions"] == []


PRESET = {
    "name": "Warm 100%",
    "category": "blues",
    "target": "guitar",
    "effects": [{"type": "amp", "params": {"gain": 20}}],
}


def test_community(app, ann, bob, anon):
    assert anon.post("/api/community/presets", json=PRESET).status_code == 401
    pid = ann.post("/api/community/presets", json=PRESET).json()["id"]
    bob.post(f"/api/community/presets/{pid}/install")
    bob.post(f"/api/community/presets/{pid}/install")
    row = anon.get("/api/community/presets?q=100%25").json()[0]
    assert (row["installs"], row["mine"], row["author"]) == (1, False, "a")
    assert "email" not in row and "example.com" not in str(row)
    assert anon.get("/api/community/presets?q=zzz").json() == []
    assert bob.delete(f"/api/community/presets/{pid}").status_code == 404
    for i in range(5):
        assert len(anon.get("/api/community/presets").json()) == 1
        signup(app, f"r{i}@example.com").post(f"/api/community/presets/{pid}/report", json={"reason": "spam"})
    assert anon.get("/api/community/presets").json() == []
    assert ann.delete(f"/api/community/presets/{pid}").status_code == 204


@pytest.mark.parametrize(
    "fx",
    [
        [],
        [{"type": "<b>", "params": {}}],
        [{"type": "amp", "params": {"gain": 1e9}}],
        [{"type": "amp", "params": {}, "x": 1}],
    ],
)
def test_bad_presets_are_refused(ann, fx):
    assert ann.post("/api/community/presets", json={**PRESET, "effects": fx}).status_code == 422


def drain():
    while j := worker.claim():
        worker.execute(j)


@pytest.mark.skipif(not worker.transcode_available(), reason="ffmpeg is not installed")
def test_transcode_job(ann, bob, tmp_path):
    src = tmp_path / "a.wav"
    src.write_bytes(wav(16_000))
    ogg = tmp_path / "a.ogg"
    subprocess.run(["ffmpeg", "-v", "error", "-i", src, ogg], check=True)
    ann.put("/api/assets/asset-0001", content=ogg.read_bytes())
    j = ann.post("/api/jobs", json={"kind": "transcode", "assetId": "asset-0001"}).json()
    assert j["status"] == "queued"
    drain()
    j = ann.get(f"/api/jobs/{j['id']}").json()
    assert (j["status"], j["results"], j["error"]) == ("done", ["audio"], None)
    assert ann.get("/api/usage").json()["recordings"] == 0
    assert ann.get(f"/api/jobs/{j['id']}/results/audio").content[:4] == b"RIFF"
    assert ann.get(f"/api/jobs/{j['id']}/results/other").status_code == 404
    assert bob.get(f"/api/jobs/{j['id']}").status_code == 404
    assert bob.get(f"/api/jobs/{j['id']}/results/audio").status_code == 404


@pytest.mark.skipif(not worker.transcode_available(), reason="ffmpeg is not installed")
def test_broken_file_fails_cleanly_and_jobs_can_be_cancelled(ann):
    ann.put("/api/assets/asset-0001", content=b"OggS" + b"\0" * 500)
    a = ann.post("/api/jobs", json={"kind": "transcode", "assetId": "asset-0001"}).json()["id"]
    b = ann.post("/api/jobs", json={"kind": "transcode", "assetId": "asset-0001"}).json()["id"]
    ann.delete(f"/api/jobs/{b}")
    drain()
    assert ann.get(f"/api/jobs/{a}").json()["error"] == "unreadable"
    assert ann.get(f"/api/jobs/{b}").json()["status"] == "cancelled"
    assert ann.post("/api/jobs", json={"kind": "transcode", "assetId": "asset-9999"}).status_code == 404


def test_a_job_is_claimed_once_and_recovered_after_a_crash(ann):
    from datetime import timedelta

    from wanger.models import now

    me = ann.get("/api/auth/me").json()["id"]
    with session_factory()() as db:
        db.add(Job(user_id=me, kind="transcode", asset_id="asset-0001", results=[]))
        db.commit()
    jid = worker.claim()
    assert jid and worker.claim() is None
    with session_factory()() as db:
        db.get(Job, jid).updated_at = now() - timedelta(minutes=5)
        db.commit()
    assert worker.claim() == jid


@pytest.mark.skipif("WANGER_TEST_STEMS" not in os.environ, reason="downloads a model and takes a minute")
def test_real_stem_separation(ann, tmp_path):
    src = tmp_path / "mix.wav"
    synth = (
        "sine=110:d=6[a];"
        "anoisesrc=d=6:a=0.5,volume='lt(mod(t,0.5),0.04)':eval=frame[b];[a][b]amix=normalize=0"
    )
    subprocess.run(["ffmpeg", "-v", "error", "-filter_complex", synth, "-ac", "1", src], check=True)
    ann.put("/api/assets/asset-0001", content=src.read_bytes())
    jid = ann.post("/api/jobs", json={"kind": "stems", "assetId": "asset-0001"}).json()["id"]
    drain()
    j = ann.get(f"/api/jobs/{jid}").json()
    assert (j["status"], j["error"]) == ("done", None)
    assert set(j["results"]) == {"vocals", "drums", "bass", "other"}
    data = {n: ann.get(f"/api/jobs/{jid}/results/{n}").content for n in j["results"]}

    def energy(name, band):
        f = tmp_path / f"{name}.wav"
        f.write_bytes(data[name])
        cmd = ["ffmpeg", "-hide_banner", "-i", f, "-af", f"{band},volumedetect", "-f", "null", "-"]
        log = subprocess.run(cmd, capture_output=True, text=True, check=True).stderr
        return float(log.split("mean_volume:")[1].split()[0])

    low, high = "lowpass=200", "highpass=2000"
    assert energy("drums", high) > energy("vocals", high) + 6
    assert max(energy(n, low) for n in ("bass", "other")) > energy("vocals", low) + 6


def test_stem_separation_is_reported_honestly(ann, monkeypatch):
    ann.put("/api/assets/asset-0001", content=wav())
    monkeypatch.setattr("wanger.routes.jobs.stems_available", lambda: False)
    assert ann.post("/api/jobs", json={"kind": "stems", "assetId": "asset-0001"}).status_code == 501


def test_ai_proxy(ann, monkeypatch):
    msg = {"messages": [{"role": "user", "content": "private question"}]}
    assert ann.post("/api/ai/chat", json=msg).status_code == 501
    monkeypatch.setenv("WANGER_AI_BASE_URL", "http://model.test/v1")
    monkeypatch.setenv("WANGER_AI_MODEL", "tiny")
    monkeypatch.setenv("WANGER_AI_API_KEY", "sk-secret")
    monkeypatch.setenv("WANGER_AI_DAILY_LIMIT", "2")
    config.get_settings.cache_clear()
    seen = []

    def handler(req: httpx.Request) -> httpx.Response:
        seen.append(req)
        if len(seen) == 2:
            return httpx.Response(500, text="sk-secret leaked by provider")
        return httpx.Response(200, json={"choices": [{"message": {"content": "hi"}}]})

    real = httpx.AsyncClient
    monkeypatch.setattr(
        "wanger.routes.ai.httpx.AsyncClient", lambda **k: real(transport=httpx.MockTransport(handler), **k)
    )
    assert ann.post("/api/ai/chat", json=msg).json()["choices"][0]["message"]["content"] == "hi"
    assert seen[0].headers["authorization"] == "Bearer sk-secret"
    r = ann.post("/api/ai/chat", json=msg)
    assert r.status_code == 502 and "sk-secret" not in r.text
    assert ann.post("/api/ai/chat", json=msg).status_code == 429
    with session_factory()() as db:
        row = db.query(AiRequest).first()
        assert row.prompt_chars == 16 and "private" not in str(vars(row))


def test_migrations_match_the_models_and_can_be_undone(env):
    from alembic import command
    from alembic.autogenerate import compare_metadata
    from alembic.config import Config
    from alembic.migration import MigrationContext

    from wanger.db import Base, get_engine

    from .conftest import ROOT

    with get_engine().connect() as c:
        assert compare_metadata(MigrationContext.configure(c), Base.metadata) == []
    cfg = Config(ROOT / "alembic.ini")
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")


def test_web_app_is_served_with_fallback(env, tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    from wanger.main import create_app

    web = tmp_path / "web"
    (web / "assets").mkdir(parents=True)
    (web / "index.html").write_text("app")
    (web / "assets" / "a.js").write_text("js")
    (web / "assets" / "big.js").write_text("x" * 5000)
    (tmp_path / "secret.txt").write_text("secret")
    monkeypatch.setenv("WANGER_WEB_DIR", str(web))
    config.get_settings.cache_clear()
    c = TestClient(create_app())
    assert c.get("/studio/abc").text == "app"
    assert "immutable" in c.get("/assets/a.js").headers["cache-control"]
    assert c.get("/%2e%2e/secret.txt").text == "app"
    assert c.get("/api/nope").status_code == 404
    assert c.get("/assets/big.js").headers["content-encoding"] == "gzip"
    assert "content-encoding" not in c.get("/api/openapi.json").headers

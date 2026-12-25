from .conftest import doc, put, signup, wav


def up(c, aid, **kw):
    return c.put(f"/api/assets/{aid}", content=wav(**kw))


def files(tmp_path):
    return [p for p in (tmp_path / "files").rglob("*") if p.is_file()]


def test_save_load_and_conflict(ann):
    assert up(ann, "asset-0001").status_code == 201
    assert put(ann, "project-1", 0, "asset-0001").json()["revision"] == 1
    assert put(ann, "project-1", 1, "asset-0001", name="New").json()["revision"] == 2
    r = put(ann, "project-1", 1, "asset-0001")
    assert (r.status_code, r.json()["detail"]) == (409, "conflict")
    p = ann.get("/api/projects/project-1").json()
    assert p["name"] == "New" and p["document"]["tracks"][0]["regions"][0]["assetId"] == "asset-0001"
    assert [x["revision"] for x in ann.get("/api/projects/project-1/revisions").json()] == [2, 1]
    assert ann.get("/api/projects/project-1?revision=1").json()["revision"] == 1


def test_asset_round_trip_is_exact_and_served_as_download(ann):
    b = wav()
    ann.put("/api/assets/asset-0001", content=b)
    r = ann.get("/api/assets/asset-0001")
    assert r.content == b
    assert r.headers["content-type"] == "application/octet-stream"
    assert r.headers["content-disposition"] == "attachment"
    assert up(ann, "asset-0001").status_code == 409


def test_strangers_see_nothing(ann, bob, anon):
    up(ann, "asset-0001")
    put(ann, "project-1", 0, "asset-0001")
    for c, code in ((bob, 404), (anon, 401)):
        assert c.get("/api/projects/project-1").status_code == code
        assert c.get("/api/assets/asset-0001").status_code == code
        assert c.delete("/api/projects/project-1").status_code == code
        assert c.get("/api/projects/project-1/members").status_code == code
    assert bob.get("/api/projects").json() == []
    # naming someone else's recording in your own project must not unlock it
    assert put(bob, "project-2", 0, "asset-0001").json()["detail"] == "missing-asset"
    assert bob.get("/api/assets/asset-0001").status_code == 404
    assert bob.get("/api/projects/project-2").status_code == 404


def test_sharing_roles(app, ann, bob):
    up(ann, "asset-0001")
    put(ann, "project-1", 0, "asset-0001")

    def share(role):
        return ann.post("/api/projects/project-1/members", json={"email": "bob@example.com", "role": role})

    assert share("viewer").status_code == 204
    assert bob.get("/api/projects").json()[0]["role"] == "viewer"
    assert bob.get("/api/assets/asset-0001").status_code == 200
    assert put(bob, "project-1", 1, "asset-0001").status_code == 403
    assert (
        bob.post(
            "/api/projects/project-1/members", json={"email": "c@example.com", "role": "editor"}
        ).status_code
        == 403
    )
    share("editor")
    up(bob, "asset-0002")
    assert put(bob, "project-1", 1, "asset-0001", "asset-0002").status_code == 200
    assert ann.get("/api/assets/asset-0002").status_code == 200
    assert bob.delete("/api/projects/project-1").status_code == 403
    uid = bob.get("/api/auth/me").json()["id"]
    assert ann.delete(f"/api/projects/project-1/members/{uid}").status_code == 204
    assert bob.get("/api/projects/project-1").status_code == 404
    assert bob.get("/api/assets/asset-0001").status_code == 404
    assert (
        ann.post(
            "/api/projects/project-1/members", json={"email": "x@example.com", "role": "viewer"}
        ).status_code
        == 404
    )


def test_delete_removes_files_but_not_ones_still_used(ann, tmp_path):
    up(ann, "asset-0001")
    up(ann, "asset-0002")
    put(ann, "project-1", 0, "asset-0001", "asset-0002")
    put(ann, "project-2", 0, "asset-0002")
    assert ann.delete("/api/projects/project-1").status_code == 204
    assert ann.get("/api/assets/asset-0001").status_code == 404
    assert ann.get("/api/assets/asset-0002").status_code == 200
    assert len(files(tmp_path)) == 1


def test_a_recent_upload_for_another_save_survives_cleanup(ann):
    up(ann, "asset-0001")
    put(ann, "project-1", 0, "asset-0001")
    up(ann, "asset-0002")
    ann.delete("/api/projects/project-1")
    assert put(ann, "project-2", 0, "asset-0002").status_code == 200


def test_old_revisions_and_their_audio_are_pruned(ann, tmp_path):
    for i in range(5):
        up(ann, f"asset-000{i}")
        put(ann, "project-1", i, f"asset-000{i}")
    assert [x["revision"] for x in ann.get("/api/projects/project-1/revisions").json()] == [5, 4, 3]
    assert len(files(tmp_path)) == 3


def test_upload_limits_and_type(ann, tmp_path):
    r = ann.put("/api/assets/asset-0001", content=b"<html>not audio</html>")
    assert (r.status_code, r.json()["detail"]) == (415, "not-audio")
    r = ann.put("/api/assets/asset-0001", content=wav(400_000))
    assert (r.status_code, r.json()["detail"]) == (413, "too-large")

    def chunks():  # no Content-Length, so the limit must hold while streaming
        for _ in range(20):
            yield wav(20_000)

    assert ann.put("/api/assets/asset-0001", content=chunks()).status_code == 413
    assert files(tmp_path) == []
    up(ann, "asset-0002", n=250_000)
    assert up(ann, "asset-0003", n=270_000).json()["detail"] == "quota-exceeded"


def test_bad_ids_and_documents(ann):
    assert ann.get("/api/assets/..%2F..%2Fetc").status_code in (404, 422)
    assert put(ann, "short", 0).status_code == 422
    r = ann.put(
        "/api/projects/project-1", json={"name": "x", "baseRevision": 0, "document": doc("project-9")}
    )
    assert r.status_code == 422
    assert put(ann, "project-1", 4).status_code == 409


def test_same_project_id_of_another_user_is_not_overwritten(app, ann, bob):
    put(ann, "project-1", 0)
    assert put(bob, "project-1", 0).status_code == 404
    assert signup(app, "c@example.com").get("/api/projects/project-1").status_code == 404

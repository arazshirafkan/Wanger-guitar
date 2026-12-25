import json
from datetime import timedelta
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Path, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..deps import Conf, Db, Me, Store, error, hit, project_role, used_bytes
from ..models import Asset, Profile, Project, ProjectAsset, ProjectMember, ProjectRevision, User, now
from ..storage import Storage, TooLarge

router = APIRouter(tags=["projects"])
Id = Annotated[str, Path(pattern=r"^[A-Za-z0-9_-]{8,64}$")]
ID = r"^[A-Za-z0-9_-]{8,64}$"


class Document(BaseModel, extra="allow"):
    """Only what the server relies on is checked here; the client validates the whole format on load."""

    formatVersion: int = Field(ge=1)
    id: str = Field(pattern=ID)
    tracks: list[dict[str, Any]] = Field(max_length=200)


class ProjectIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    baseRevision: int = Field(ge=0)
    document: Document


class ProjectOut(BaseModel):
    id: str
    name: str
    revision: int
    updatedAt: int
    role: Literal["owner", "editor", "viewer"]
    owner: str


class ProjectFull(ProjectOut):
    document: dict[str, Any]


class RevisionOut(BaseModel):
    revision: int
    createdAt: int


class MemberIn(BaseModel):
    email: EmailStr
    role: Literal["viewer", "editor"]


class MemberOut(BaseModel):
    userId: str
    email: str
    name: str
    role: str


def ms(d: Any) -> int:
    return int(d.timestamp() * 1000)


def asset_ids(doc: dict[str, Any]) -> set[str]:
    """Every recording the document points to: regions, their untouched originals, and takes."""
    found: set[str] = set()

    def walk(x: Any) -> None:
        if isinstance(x, dict):
            for k, v in x.items():
                if k in ("assetId", "sourceAssetId") and isinstance(v, str):
                    found.add(v)
                else:
                    walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)

    walk(doc.get("tracks", []))
    return found


def readable_asset(db: Session, asset_id: str, user: User) -> Asset | None:
    """Your own recording, or one used by a project you own or were given."""
    if mine := db.get(Asset, (user.id, asset_id)):
        return mine
    return db.scalar(
        select(Asset)
        .join(
            ProjectAsset,
            (ProjectAsset.asset_id == Asset.id) & (ProjectAsset.asset_owner_id == Asset.owner_id),
        )
        .join(Project, Project.id == ProjectAsset.project_id)
        .outerjoin(
            ProjectMember, (ProjectMember.project_id == Project.id) & (ProjectMember.user_id == user.id)
        )
        .where(Asset.id == asset_id, (Project.owner_id == user.id) | (ProjectMember.user_id == user.id))
        .limit(1)
    )


def clean_assets(db: Session, store: Storage, dropped: set[tuple[str, str]]) -> None:
    """Delete the given (owner, asset) recordings when no kept revision uses them any more.

    Uploads that never reached a project go after a day; newer ones may belong to a save in progress.
    """
    used = select(ProjectAsset.asset_id).where(
        ProjectAsset.asset_id == Asset.id, ProjectAsset.asset_owner_id == Asset.owner_id
    )
    owners = {o for o, _ in dropped}
    unused = select(Asset).where(Asset.owner_id.in_(owners), ~used.exists())
    day_ago = now() - timedelta(days=1)
    gone = [a for a in db.scalars(unused) if (a.owner_id, a.id) in dropped or a.created_at < day_ago]
    keys = [a.storage_key for a in gone]
    for a in gone:
        db.delete(a)
    db.commit()
    for k in keys:
        store.delete(k)


def links(db: Session, project_id: str, up_to: int | None = None) -> set[tuple[str, str]]:
    q = select(ProjectAsset.asset_owner_id, ProjectAsset.asset_id).where(
        ProjectAsset.project_id == project_id
    )
    if up_to is not None:
        q = q.where(ProjectAsset.revision <= up_to)
    return {(o, a) for o, a in db.execute(q)}


def out(db: Session, p: Project, role: str) -> dict[str, Any]:
    owner = db.get(Profile, p.owner_id)
    return {
        "id": p.id,
        "name": p.name,
        "revision": p.revision,
        "updatedAt": ms(p.updated_at),
        "role": role,
        "owner": owner.display_name if owner else "",
    }


@router.get("/projects")
def list_projects(db: Db, me: Me) -> list[ProjectOut]:
    rows = [(p, "owner") for p in db.scalars(select(Project).where(Project.owner_id == me.id))]
    rows += [
        (p, role)
        for p, role in db.execute(
            select(Project, ProjectMember.role)
            .join(ProjectMember, ProjectMember.project_id == Project.id)
            .where(ProjectMember.user_id == me.id)
        )
    ]
    rows.sort(key=lambda r: r[0].updated_at, reverse=True)
    return [ProjectOut(**out(db, p, r)) for p, r in rows]


@router.get("/projects/{project_id}")
def get_project(project_id: Id, db: Db, me: Me, revision: int | None = None) -> ProjectFull:
    p, role = project_role(db, project_id, me)
    rev = db.get(ProjectRevision, (p.id, revision or p.revision))
    if rev is None:
        raise error(404, "not-found")
    return ProjectFull(**{**out(db, p, role), "revision": rev.revision}, document=rev.document)


@router.get("/projects/{project_id}/revisions")
def revisions(project_id: Id, db: Db, me: Me) -> list[RevisionOut]:
    project_role(db, project_id, me)
    q = select(ProjectRevision).where(ProjectRevision.project_id == project_id)
    return [
        RevisionOut(revision=r.revision, createdAt=ms(r.created_at))
        for r in db.scalars(q.order_by(ProjectRevision.revision.desc()))
    ]


@router.put("/projects/{project_id}")
def put_project(project_id: Id, body: ProjectIn, db: Db, conf: Conf, me: Me, store: Store) -> ProjectOut:
    doc = body.document.model_dump()
    if body.document.id != project_id:
        raise error(422, "invalid")
    if len(json.dumps(doc)) > conf.max_document_bytes:
        raise error(413, "too-large")
    p = db.scalar(select(Project).where(Project.id == project_id).with_for_update())
    if p is None:
        if body.baseRevision:
            raise error(409, "conflict")
        p = Project(id=project_id, owner_id=me.id, name=body.name, revision=1)
        role = "owner"
        db.add(p)
    else:
        p, role = project_role(db, project_id, me)
        if role == "viewer":
            raise error(403, "forbidden")
        if body.baseRevision != p.revision:
            raise error(409, "conflict")
        p.revision += 1
        p.name = body.name
        p.updated_at = now()
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise error(409, "conflict") from None
    # Only recordings the author can already read may be referenced, or ids could be used to steal audio
    for aid in asset_ids(doc):
        a = readable_asset(db, aid, me)
        if a is None:
            db.rollback()
            raise error(422, "missing-asset")
        db.add(ProjectAsset(project_id=p.id, revision=p.revision, asset_id=a.id, asset_owner_id=a.owner_id))
    db.add(ProjectRevision(project_id=p.id, revision=p.revision, document=doc, author_id=me.id))
    old = p.revision - conf.keep_revisions
    dropped = links(db, p.id, old)
    if old > 0:
        db.execute(
            delete(ProjectRevision).where(ProjectRevision.project_id == p.id, ProjectRevision.revision <= old)
        )
        db.execute(delete(ProjectAsset).where(ProjectAsset.project_id == p.id, ProjectAsset.revision <= old))
    db.commit()
    if old > 0:
        clean_assets(db, store, dropped)
    return ProjectOut(**out(db, p, role))


@router.delete("/projects/{project_id}", status_code=204)
def delete_project(project_id: Id, db: Db, me: Me, store: Store) -> None:
    p, role = project_role(db, project_id, me)
    if role != "owner":
        raise error(403, "forbidden")
    dropped = links(db, p.id)
    db.delete(p)
    db.commit()
    clean_assets(db, store, dropped)


# ---- sharing ----


@router.get("/projects/{project_id}/members")
def members(project_id: Id, db: Db, me: Me) -> list[MemberOut]:
    p, _ = project_role(db, project_id, me)
    rows = db.execute(
        select(User, Profile.display_name, ProjectMember.role)
        .join(ProjectMember, ProjectMember.user_id == User.id)
        .outerjoin(Profile, Profile.user_id == User.id)
        .where(ProjectMember.project_id == p.id)
    )
    owner = db.get(User, p.owner_id)
    prof = db.get(Profile, p.owner_id)
    head = (
        [MemberOut(userId=owner.id, email=owner.email, name=prof.display_name if prof else "", role="owner")]
        if owner
        else []
    )
    return head + [MemberOut(userId=u.id, email=u.email, name=n or "", role=r) for u, n, r in rows]


@router.post("/projects/{project_id}/members", status_code=204)
def add_member(project_id: Id, body: MemberIn, db: Db, me: Me) -> None:
    p, role = project_role(db, project_id, me)
    if role != "owner":
        raise error(403, "forbidden")
    hit(db, f"share:{me.id}", 20)
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if user is None:
        raise error(404, "not-found")
    if user.id == me.id:
        raise error(422, "invalid")
    if m := db.get(ProjectMember, (p.id, user.id)):
        m.role = body.role
    else:
        db.add(ProjectMember(project_id=p.id, user_id=user.id, role=body.role))
    db.commit()


@router.delete("/projects/{project_id}/members/{user_id}", status_code=204)
def remove_member(project_id: Id, user_id: Id, db: Db, me: Me) -> None:
    p, role = project_role(db, project_id, me)
    # members may leave; only the owner may remove someone else
    if role != "owner" and user_id != me.id:
        raise error(403, "forbidden")
    db.execute(
        delete(ProjectMember).where(ProjectMember.project_id == p.id, ProjectMember.user_id == user_id)
    )
    db.commit()


# ---- recordings ----


@router.get("/assets/{asset_id}/status")
def asset_status(asset_id: Id, db: Db, me: Me) -> dict[str, bool]:
    return {"exists": readable_asset(db, asset_id, me) is not None}


@router.put("/assets/{asset_id}", status_code=201)
async def put_asset(
    asset_id: Id, request: Request, db: Db, conf: Conf, me: Me, store: Store, name: str = "audio"
) -> dict[str, Any]:
    if db.get(Asset, (me.id, asset_id)):
        raise error(409, "exists")  # recordings are immutable, an edit is a new id
    left = conf.user_quota_bytes - used_bytes(db, me.id)
    try:
        declared = int(request.headers.get("content-length", "0"))
    except ValueError:
        raise error(422, "invalid") from None
    if declared > conf.max_upload_bytes:
        raise error(413, "too-large")
    if declared > left:
        raise error(413, "quota-exceeded")
    key = f"{me.id}/{asset_id.lower()}-{now().timestamp():.0f}"
    try:
        size, sha = await store.write(key, request.stream(), min(left, conf.max_upload_bytes))
    except TooLarge:
        raise error(413, "too-large") from None
    if not sniff(store, key):
        store.delete(key)
        raise error(415, "not-audio")
    db.add(Asset(owner_id=me.id, id=asset_id, name=name[:200], size=size, sha256=sha, storage_key=key))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        store.delete(key)
        raise error(409, "exists") from None
    return {"id": asset_id, "size": size, "sha256": sha}


def sniff(store: Storage, key: str) -> bool:
    """Go by the bytes, not by the name or the declared type."""
    with store.path(key).open("rb") as f:
        h = f.read(16)
    return (
        (h[:4] in (b"RIFF", b"RF64") and h[8:12] == b"WAVE")
        or h[:4] in (b"fLaC", b"OggS", b"FORM", b"\x1aE\xdf\xa3")
        or h[:3] == b"ID3"
        or h[4:8] == b"ftyp"
        or (len(h) > 1 and h[0] == 0xFF and h[1] & 0xE0 == 0xE0)
    )


@router.get("/assets/{asset_id}")
def get_asset(asset_id: Id, db: Db, me: Me, store: Store) -> FileResponse:
    a = readable_asset(db, asset_id, me)
    if a is None:
        raise error(404, "not-found")
    # sent as a download with a neutral type, so an uploaded file can never run as a page on this origin
    return FileResponse(
        store.path(a.storage_key),
        media_type="application/octet-stream",
        headers={"Content-Disposition": "attachment", "Cache-Control": "private, max-age=86400"},
    )


@router.get("/usage")
def usage(db: Db, me: Me, conf: Conf) -> dict[str, int]:
    n = db.scalar(select(func.count()).select_from(Asset).where(Asset.owner_id == me.id)) or 0
    return {"used": used_bytes(db, me.id), "quota": conf.user_quota_bytes, "recordings": n}

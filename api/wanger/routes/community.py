from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Path, Query
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import delete, func, select

from ..deps import Admin, Db, MaybeMe, Me, error, limited
from ..models import PresetInstall, PresetReport, Profile, SharedPreset

router = APIRouter(prefix="/community", tags=["community"])
Id = Annotated[str, Path(pattern=r"^[0-9a-f-]{36}$")]
HIDE_AFTER = 5


class Effect(BaseModel, extra="forbid"):
    type: str = Field(pattern=r"^[a-z]{2,20}$")
    bypass: bool = False
    params: dict[str, float] = Field(max_length=30)

    @field_validator("params")
    @classmethod
    def finite(cls, v: dict[str, float]) -> dict[str, float]:
        if any(abs(x) > 1e6 or x != x for x in v.values()) or any(len(k) > 24 for k in v):
            raise ValueError("parameter out of range")
        return v


class PresetIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    description: str = Field("", max_length=400)
    category: str = Field(pattern=r"^[A-Za-z]{2,30}$")
    target: Literal["guitar", "vocal"]
    effects: list[Effect] = Field(min_length=1, max_length=20)


class PresetOut(PresetIn):
    id: str
    author: str
    installs: int
    mine: bool
    createdAt: int


class ReportIn(BaseModel):
    reason: Literal["inappropriate", "spam", "broken"]


@router.get("/presets")
def list_presets(
    db: Db,
    me: MaybeMe,
    target: Literal["guitar", "vocal"] = "guitar",
    q: Annotated[str, Query(max_length=60)] = "",
    offset: Annotated[int, Query(ge=0, le=10_000)] = 0,
) -> list[PresetOut]:
    installs = (
        select(func.count())
        .where(PresetInstall.preset_id == SharedPreset.id)
        .correlate(SharedPreset)
        .scalar_subquery()
    )
    stmt = (
        select(SharedPreset, Profile.display_name, installs)
        .outerjoin(Profile, Profile.user_id == SharedPreset.author_id)
        .where(SharedPreset.target == target, SharedPreset.hidden.is_(False))
        .order_by(installs.desc(), SharedPreset.created_at.desc())
        .offset(offset)
        .limit(50)
    )
    if q.strip():
        stmt = stmt.where(func.lower(SharedPreset.name).contains(q.strip().lower(), autoescape=True))
    return [
        PresetOut(
            id=p.id,
            name=p.name,
            description=p.description,
            category=p.category,
            target=p.target,
            effects=p.effects,
            author=author or "",
            installs=n,
            mine=me is not None and p.author_id == me.id,
            createdAt=int(p.created_at.timestamp() * 1000),
        )
        for p, author, n in db.execute(stmt)
    ]


@router.post("/presets", status_code=201, dependencies=[Depends(limited("publish", 10, 3600))])
def publish(body: PresetIn, db: Db, me: Me) -> dict[str, Any]:
    p = SharedPreset(author_id=me.id, **body.model_dump())
    db.add(p)
    db.commit()
    return {"id": p.id}


def visible(db: Db, preset_id: str) -> SharedPreset:
    p = db.get(SharedPreset, preset_id)
    if p is None or p.hidden:
        raise error(404, "not-found")
    return p


@router.post("/presets/{preset_id}/install", status_code=204)
def install(preset_id: Id, db: Db, me: Me) -> None:
    visible(db, preset_id)
    if db.get(PresetInstall, (preset_id, me.id)) is None:
        db.add(PresetInstall(preset_id=preset_id, user_id=me.id))
        db.commit()


@router.post("/presets/{preset_id}/report", status_code=204)
def report(preset_id: Id, body: ReportIn, db: Db, me: Me) -> None:
    """One report per person. Enough of them hide the preset until the operator looks at it."""
    p = visible(db, preset_id)
    if db.get(PresetReport, (preset_id, me.id)) is None:
        db.add(PresetReport(preset_id=preset_id, user_id=me.id, reason=body.reason))
        db.flush()
        n = db.scalar(select(func.count()).where(PresetReport.preset_id == preset_id)) or 0
        p.hidden = n >= HIDE_AFTER
        db.commit()


class ReportedOut(BaseModel):
    id: str
    name: str
    description: str
    author: str
    target: str
    effects: list[Effect]
    hidden: bool
    reports: dict[str, int]


@router.get("/moderation")
def reported(db: Db, _: Admin) -> list[ReportedOut]:
    """Presets with open reports, hidden ones first."""
    reports: dict[str, dict[str, int]] = {}
    for pid, reason, n in db.execute(
        select(PresetReport.preset_id, PresetReport.reason, func.count()).group_by(
            PresetReport.preset_id, PresetReport.reason
        )
    ):
        reports.setdefault(pid, {})[reason] = n
    rows = db.execute(
        select(SharedPreset, Profile.display_name)
        .outerjoin(Profile, Profile.user_id == SharedPreset.author_id)
        .where(SharedPreset.id.in_(select(PresetReport.preset_id)))
        .order_by(SharedPreset.hidden.desc(), SharedPreset.created_at.desc())
        .limit(100)
    )
    return [
        ReportedOut(
            id=p.id,
            name=p.name,
            description=p.description,
            author=author or "",
            target=p.target,
            effects=p.effects,
            hidden=p.hidden,
            reports=reports.get(p.id, {}),
        )
        for p, author in rows
    ]


@router.post("/moderation/{preset_id}/approve", status_code=204)
def approve(preset_id: Id, db: Db, _: Admin) -> None:
    """Show the preset again and clear its reports. The same people may report it again."""
    p = db.get(SharedPreset, preset_id)
    if p is None:
        raise error(404, "not-found")
    p.hidden = False
    db.execute(delete(PresetReport).where(PresetReport.preset_id == preset_id))
    db.commit()


@router.delete("/moderation/{preset_id}", status_code=204)
def reject(preset_id: Id, db: Db, _: Admin) -> None:
    p = db.get(SharedPreset, preset_id)
    if p is None:
        raise error(404, "not-found")
    db.delete(p)
    db.commit()


@router.delete("/presets/{preset_id}", status_code=204)
def remove(preset_id: Id, db: Db, me: Me) -> None:
    p = db.get(SharedPreset, preset_id)
    if p is None or p.author_id != me.id:
        raise error(404, "not-found")
    db.delete(p)
    db.commit()

import json
from typing import Annotated, Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select

from ..deps import Db, Me, error, limited
from ..models import PracticeRow, now

router = APIRouter(prefix="/practice", tags=["practice"])
KINDS = ("sessions", "evidence", "goals", "presets")


class Row(BaseModel, extra="allow"):
    id: str = Field(pattern=r"^[A-Za-z0-9_:-]{1,64}$")


Rows = Annotated[list[Row], Field(max_length=20_000)]


class SyncBody(BaseModel):
    sessions: Rows = []
    evidence: Rows = []
    goals: Rows = []
    presets: Rows = []


@router.post("/sync", dependencies=[Depends(limited("sync", 20))])
def sync(body: SyncBody, db: Db, me: Me) -> dict[str, list[dict[str, Any]]]:
    """Merge by id and return the union. History rows never change once written; a goal may be completed."""
    have = {(r.kind, r.id): r for r in db.scalars(select(PracticeRow).where(PracticeRow.user_id == me.id))}
    for kind in KINDS:
        for row in getattr(body, kind):
            data = row.model_dump()
            if len(json.dumps(data)) > 200_000:
                raise error(413, "too-large")
            old = have.get((kind, row.id))
            if old is None:
                have[kind, row.id] = r = PracticeRow(user_id=me.id, kind=kind, id=row.id, data=data)
                db.add(r)
            elif kind == "goals" and data.get("doneAt") and not old.data.get("doneAt"):
                old.data = data
                old.updated_at = now()
    if len(have) > 60_000:
        db.rollback()
        raise error(413, "quota-exceeded")
    db.commit()
    out: dict[str, list[dict[str, Any]]] = {k: [] for k in KINDS}
    for (kind, _), r in have.items():
        out[kind].append(r.data)
    return out


@router.delete("", status_code=204)
def clear(db: Db, me: Me) -> None:
    for r in db.scalars(select(PracticeRow).where(PracticeRow.user_id == me.id)):
        db.delete(r)
    db.commit()

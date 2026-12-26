from typing import Annotated, Literal

from fastapi import APIRouter, Path
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from ..deps import Conf, Db, Me, Store, error
from ..models import Job, now
from ..worker import stems_available, transcode_available
from .projects import readable_asset

router = APIRouter(prefix="/jobs", tags=["jobs"])
Id = Annotated[str, Path(pattern=r"^[0-9a-f-]{36}$")]


class JobIn(BaseModel):
    kind: Literal["stems", "transcode"]
    assetId: str = Field(pattern=r"^[A-Za-z0-9_-]{8,64}$")


class JobOut(BaseModel):
    id: str
    status: str
    progress: float
    error: str | None
    results: list[str]


def job_out(j: Job) -> JobOut:
    return JobOut(id=j.id, status=j.status, progress=j.progress, error=j.error, results=j.results)


def mine(db: Db, job_id: str, me: Me) -> Job:
    j = db.get(Job, job_id)
    if j is None or j.user_id != me.id:
        raise error(404, "not-found")
    return j


@router.post("", status_code=202)
def create(body: JobIn, db: Db, conf: Conf, me: Me) -> JobOut:
    if not (stems_available() if body.kind == "stems" else transcode_available()):
        raise error(501, "not-available")
    if readable_asset(db, body.assetId, me) is None:
        raise error(404, "not-found")
    active = select(func.count()).where(Job.user_id == me.id, Job.status.in_(["queued", "running"]))
    if (db.scalar(active) or 0) >= conf.max_jobs_per_user:
        raise error(429, "rate-limited")
    j = Job(user_id=me.id, kind=body.kind, asset_id=body.assetId, results=[])
    db.add(j)
    db.commit()
    return job_out(j)


@router.get("/{job_id}")
def get(job_id: Id, db: Db, me: Me) -> JobOut:
    return job_out(mine(db, job_id, me))


@router.delete("/{job_id}", status_code=204)
def cancel(job_id: Id, db: Db, me: Me) -> None:
    j = mine(db, job_id, me)
    if j.status in ("queued", "running"):
        j.status = "cancelled"  # a running worker notices this and stops its process
        j.updated_at = now()
        db.commit()


@router.get("/{job_id}/results/{name}")
def result(job_id: Id, name: str, db: Db, me: Me, store: Store) -> FileResponse:
    j = mine(db, job_id, me)
    if j.status != "done" or name not in j.results:
        raise error(404, "not-found")
    path = store.path(f"jobs/{j.id}/{name}.wav")
    if not path.exists():
        raise error(404, "not-found")
    return FileResponse(
        path, media_type="application/octet-stream", headers={"Content-Disposition": "attachment"}
    )

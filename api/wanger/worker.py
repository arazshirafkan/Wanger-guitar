"""Runs queued jobs. Jobs live in the database, so a restart loses nothing and no extra service is needed."""

import logging
import shutil
import subprocess  # nosec B404
import tempfile
import threading
import time
from collections.abc import Callable
from datetime import timedelta
from functools import lru_cache
from importlib.util import find_spec
from pathlib import Path

from sqlalchemy import select, update

from .config import get_settings
from .db import session_factory
from .models import Job, now
from .storage import get_storage

log = logging.getLogger("wanger.worker")
STEMS = ("vocals", "drums", "bass", "other")
STALE = timedelta(minutes=2)
LIMIT_SECONDS = 1800


class Cancelled(Exception):
    pass


class JobError(Exception):
    """Carries a short code that is safe to show."""


@lru_cache
def transcode_available() -> bool:
    return shutil.which("ffmpeg") is not None


@lru_cache
def stems_available() -> bool:
    return transcode_available() and find_spec("demucs") is not None


def run(cmd: list[str], beat: Callable[[], None], log_file: Path, error: str = "unreadable") -> None:
    """Run a command without a shell, checking for cancellation while it works."""
    with log_file.open("wb") as err:
        p = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=err, stderr=err)  # nosec B603
        started = time.monotonic()
        try:
            while p.poll() is None:
                beat()
                if time.monotonic() - started > LIMIT_SECONDS:
                    raise JobError("timeout")
                time.sleep(0.5)
        finally:
            if p.poll() is None:
                p.kill()
                p.wait()
    if p.returncode:
        log.warning("job command failed: %s", log_file.read_text(errors="replace")[-500:])
        raise JobError(error)


def decode(src: Path, dest: Path, beat: Callable[[], None], rate: int | None = None) -> None:
    # only the file protocol: a crafted playlist must not make the server fetch other files or addresses
    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-protocol_whitelist", "file,pipe"]
    cmd += ["-i", str(src), "-map", "0:a:0", "-vn", "-ac", "2", *(["-ar", str(rate)] if rate else [])]
    run([*cmd, "-c:a", "pcm_f32le", "-t", "1800", "-y", str(dest)], beat, dest.with_suffix(".log"))


def separate(src: Path, out: Path, beat: Callable[[], None]) -> dict[str, Path]:
    import sys

    model = get_settings().stems_model
    wav = out / "input.wav"
    decode(src, wav, beat, 44100)
    cmd = [sys.executable, "-m", "demucs", "-n", model, "--float32", "-o", str(out), str(wav)]
    run(cmd, beat, out / "demucs.log", "model")
    found = {n: out / model / "input" / f"{n}.wav" for n in STEMS}
    if not all(p.exists() for p in found.values()):
        raise JobError("model")
    return found


def transcode(src: Path, out: Path, beat: Callable[[], None]) -> dict[str, Path]:
    dest = out / "audio.wav"
    decode(src, dest, beat)
    return {"audio": dest}


def claim() -> str | None:
    """Take one job. The conditional update makes sure two workers never get the same one."""
    with session_factory()() as db:
        # a job whose worker died stops reporting; give it back to the queue, by age
        db.execute(
            update(Job).where(Job.status == "running", Job.updated_at < now() - STALE).values(status="queued")
        )
        db.commit()
        for jid in db.scalars(select(Job.id).where(Job.status == "queued").order_by(Job.created_at).limit(5)):
            r = db.execute(
                update(Job)
                .where(Job.id == jid, Job.status == "queued")
                .values(status="running", updated_at=now(), progress=0.02)
                .returning(Job.id)
            ).first()
            db.commit()
            if r:
                return jid
    return None


def execute(job_id: str) -> None:
    from .models import User
    from .routes.projects import clean_assets, readable_asset

    store = get_storage()
    with session_factory()() as db, tempfile.TemporaryDirectory(prefix="wanger-") as tmp:
        j = db.get(Job, job_id)
        user = db.get(User, j.user_id) if j else None
        if j is None or user is None:
            return
        last = 0.0
        t0 = time.monotonic()
        expected = 90.0 if j.kind == "stems" else 6.0

        def beat() -> None:
            nonlocal last
            if time.monotonic() - last < 1:
                return
            last = time.monotonic()
            db.refresh(j)
            if j.status == "cancelled":
                raise Cancelled
            # neither tool reports progress reliably; this time estimate never claims to be finished
            j.progress = min(0.95, (last - t0) / (last - t0 + expected))
            j.updated_at = now()
            db.commit()

        try:
            asset = readable_asset(db, j.asset_id, user)
            if asset is None:
                raise JobError("not-found")
            src = store.path(asset.storage_key)
            files = (separate if j.kind == "stems" else transcode)(src, Path(tmp), beat)
            for name, path in files.items():
                store.put_file(f"jobs/{j.id}/{name}.wav", path)
            j.status, j.progress, j.results = "done", 1.0, list(files)
        except Cancelled:
            store.delete_prefix(f"jobs/{j.id}")
        except JobError as e:
            j.status, j.error = "failed", str(e)
        except Exception:
            log.exception("job crashed")
            db.rollback()
            j.status, j.error = "failed", "server"
        # the upload was only made for this job, unless a project uses it too
        clean_assets(db, store, {(user.id, j.asset_id)})
        j.updated_at = now()
        db.commit()


def clean_results() -> None:
    """Results are copies the client has already fetched; they are removed after a day."""
    store = get_storage()
    with session_factory()() as db:
        old = now() - timedelta(hours=get_settings().job_result_hours)
        for j in db.scalars(
            select(Job).where(Job.updated_at < old, Job.status.not_in(["queued", "running"]))
        ):
            store.delete_prefix(f"jobs/{j.id}")
            db.delete(j)
        db.commit()


def loop(stop: threading.Event) -> None:
    cleaned = 0.0
    while not stop.is_set():
        try:
            if time.monotonic() - cleaned > 3600 or not cleaned:
                clean_results()
                cleaned = time.monotonic()
            job = claim()
        except Exception:
            log.exception("worker could not read the queue")
            stop.wait(10)
            continue
        if job:
            execute(job)
        else:
            stop.wait(1)


def main() -> None:
    logging.basicConfig(level=logging.INFO)
    log.info("worker started")
    loop(threading.Event())


if __name__ == "__main__":
    main()

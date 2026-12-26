import hashlib
import secrets
from collections.abc import Callable
from datetime import timedelta
from typing import Annotated

from fastapi import Depends, HTTPException, Request, Response
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .config import Settings, get_settings
from .db import get_db
from .models import Asset, Project, ProjectMember, RateEvent, User, UserSession, now
from .storage import Storage, get_storage

COOKIE = "wanger_session"

Db = Annotated[Session, Depends(get_db)]
Conf = Annotated[Settings, Depends(get_settings)]
Store = Annotated[Storage, Depends(get_storage)]


def error(status: int, code: str) -> HTTPException:
    """Errors carry a stable code; the client owns the wording and the language."""
    return HTTPException(status, code)


def token_hash(token: str) -> bytes:
    return hashlib.sha256(token.encode()).digest()


def start_session(db: Session, conf: Settings, user: User, response: Response) -> None:
    token = secrets.token_urlsafe(32)
    db.execute(delete(UserSession).where(UserSession.expires_at < now()))
    db.add(
        UserSession(
            token_hash=token_hash(token),
            user_id=user.id,
            expires_at=now() + timedelta(days=conf.session_days),
        )
    )
    db.commit()
    response.set_cookie(
        COOKIE,
        token,
        max_age=conf.session_days * 86400,
        httponly=True,
        secure=conf.secure_cookies,
        samesite="lax",
        path="/",
    )


def optional_user(request: Request, db: Db) -> User | None:
    token = request.cookies.get(COOKIE)
    if not token:
        return None
    return db.scalar(
        select(User)
        .join(UserSession, UserSession.user_id == User.id)
        .where(UserSession.token_hash == token_hash(token), UserSession.expires_at > now())
    )


def current_user(user: Annotated[User | None, Depends(optional_user)]) -> User:
    if user is None:
        raise error(401, "not-signed-in")
    return user


def is_admin(conf: Settings, user: User | None) -> bool:
    """The address must be confirmed: otherwise anyone could register a listed address first."""
    return (
        user is not None
        and user.verified_at is not None
        and user.email in {e.strip().lower() for e in conf.admin_emails}
    )


def admin_user(conf: Conf, user: Annotated[User, Depends(current_user)]) -> User:
    if not is_admin(conf, user):
        raise error(403, "forbidden")
    return user


Admin = Annotated[User, Depends(admin_user)]
Me = Annotated[User, Depends(current_user)]
MaybeMe = Annotated[User | None, Depends(optional_user)]


def client_ip(request: Request, conf: Settings) -> str:
    if conf.trust_proxy and (fwd := request.headers.get("x-forwarded-for")):
        # the last entry is the one our own proxy added; earlier ones can be forged
        return fwd.split(",")[-1].strip()
    return request.client.host if request.client else "unknown"


def hit(db: Session, bucket: str, limit: int, seconds: int = 60) -> None:
    since = now() - timedelta(seconds=seconds)
    n = db.scalar(select(func.count()).where(RateEvent.bucket == bucket, RateEvent.at > since)) or 0
    if n >= limit:
        raise error(429, "rate-limited")
    db.add(RateEvent(bucket=bucket))
    db.execute(delete(RateEvent).where(RateEvent.at < now() - timedelta(days=1)))
    db.commit()


def limited(name: str, limit: int, seconds: int = 60) -> Callable[..., None]:
    def dep(db: Db, me: Me) -> None:
        hit(db, f"{name}:{me.id}", limit, seconds)

    return dep


def project_role(db: Session, project_id: str, user: User) -> tuple[Project, str]:
    """404 for strangers, so the reply does not reveal which project ids exist."""
    p = db.get(Project, project_id)
    if p is None:
        raise error(404, "not-found")
    if p.owner_id == user.id:
        return p, "owner"
    m = db.get(ProjectMember, (project_id, user.id))
    if m is None:
        raise error(404, "not-found")
    return p, m.role


def used_bytes(db: Session, user_id: str) -> int:
    return int(
        db.scalar(select(func.coalesce(func.sum(Asset.size), 0)).where(Asset.owner_id == user_id)) or 0
    )

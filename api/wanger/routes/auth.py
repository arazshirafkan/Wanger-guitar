import secrets
from datetime import datetime, timedelta
from typing import Any, Literal

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from ..deps import (
    COOKIE,
    Conf,
    Db,
    MaybeMe,
    Me,
    Store,
    client_ip,
    error,
    hit,
    is_admin,
    start_session,
    token_hash,
    used_bytes,
)
from ..mail import send_link
from ..models import (
    Asset,
    EmailToken,
    Job,
    PracticeRow,
    Profile,
    Project,
    ProjectAsset,
    ProjectRevision,
    SharedPreset,
    User,
    UserSession,
    now,
)

router = APIRouter(prefix="/auth", tags=["auth"])
hasher = PasswordHasher()
# verified when an email is unknown, so timing does not tell which addresses have accounts
_DUMMY = hasher.hash("not a password anyone has")
COMMON = {"password12", "password123", "1234567890", "12345678910", "qwertyuiop", "0987654321", "1111111111"}


class Login(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=200)


Lang = Literal["en", "fa"]


class Forgot(BaseModel):
    email: EmailStr
    lang: Lang = "en"


class Reset(BaseModel):
    token: str = Field(min_length=20, max_length=100)
    password: str = Field(min_length=1, max_length=200)


class Verify(BaseModel):
    token: str = Field(min_length=20, max_length=100)


class ChangePassword(BaseModel):
    current: str = Field(min_length=1, max_length=200)
    password: str = Field(min_length=1, max_length=200)


class LangIn(BaseModel):
    lang: Lang = "en"


class Register(Login):
    lang: Lang = "en"
    name: str = Field("", max_length=60)


class MeOut(BaseModel):
    id: str
    email: str
    name: str
    storageUsed: int
    storageQuota: int
    verified: bool
    admin: bool


def me_out(db: Db, conf: Conf, user: User) -> MeOut:
    p = db.get(Profile, user.id)
    return MeOut(
        id=user.id,
        email=user.email,
        name=p.display_name if p else "",
        storageUsed=used_bytes(db, user.id),
        storageQuota=conf.user_quota_bytes,
        verified=user.verified_at is not None,
        admin=is_admin(conf, user),
    )


def check_password(password: str, email: str) -> None:
    if len(password) < 10 or password.lower() in COMMON or password.lower() == email:
        raise error(422, "weak-password")


def new_link(db: Db, user: User, purpose: str, life: timedelta) -> str:
    """A fresh link replaces earlier ones of its kind."""
    token = secrets.token_urlsafe(32)
    db.execute(
        delete(EmailToken).where(
            (EmailToken.expires_at < now())
            | ((EmailToken.user_id == user.id) & (EmailToken.purpose == purpose))
        )
    )
    db.add(
        EmailToken(token_hash=token_hash(token), user_id=user.id, purpose=purpose, expires_at=now() + life)
    )
    db.commit()
    return token


def use_link(db: Db, token: str, purpose: str) -> User:
    """Deleting first makes a link work once, even for two requests at the same moment."""
    uid = db.scalar(
        delete(EmailToken)
        .where(
            EmailToken.token_hash == token_hash(token),
            EmailToken.purpose == purpose,
            EmailToken.expires_at > now(),
        )
        .returning(EmailToken.user_id)
    )
    user = db.get(User, uid) if uid else None
    if user is None:
        raise error(400, "bad-link")
    return user


def send_verify(db: Db, conf: Conf, tasks: BackgroundTasks, user: User, lang: str) -> None:
    if conf.mail_enabled and user.verified_at is None:
        token = new_link(db, user, "verify", timedelta(days=1))
        tasks.add_task(send_link, conf, user.email, "verify", lang, token)


@router.post("/register", status_code=201)
def register(
    body: Register, request: Request, response: Response, db: Db, conf: Conf, tasks: BackgroundTasks
) -> MeOut:
    if not conf.registration:
        raise error(403, "forbidden")
    hit(db, f"register:{client_ip(request, conf)}", conf.login_attempts_per_minute)
    email = body.email.lower()
    check_password(body.password, email)
    user = User(email=email, password_hash=hasher.hash(body.password))
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise error(409, "email-taken") from None
    db.add(Profile(user_id=user.id, display_name=body.name.strip()))
    start_session(db, conf, user, response)
    send_verify(db, conf, tasks, user, body.lang)
    return me_out(db, conf, user)


@router.post("/forgot", status_code=204)
def forgot(body: Forgot, request: Request, db: Db, conf: Conf, tasks: BackgroundTasks) -> None:
    """Answers the same whether or not the address has an account."""
    if not conf.mail_enabled:
        raise error(503, "no-mail")
    email = body.email.lower()
    hit(db, f"forgot:{client_ip(request, conf)}", conf.login_attempts_per_minute)
    user = db.scalar(select(User).where(User.email == email))
    if user is None:
        return
    try:
        hit(db, f"mail:{user.id}", 3, 3600)
    except HTTPException:
        return  # telling the caller would reveal that the account exists
    token = new_link(db, user, "reset", timedelta(hours=1))
    tasks.add_task(send_link, conf, user.email, "reset", body.lang, token)


@router.post("/reset")
def reset(body: Reset, request: Request, response: Response, db: Db, conf: Conf) -> MeOut:
    hit(db, f"reset:{client_ip(request, conf)}", conf.login_attempts_per_minute)
    user = use_link(db, body.token, "reset")
    check_password(body.password, user.email)  # a weak password rolls back, so the link stays usable
    user.password_hash = hasher.hash(body.password)
    user.verified_at = user.verified_at or now()  # the link proves the address
    db.execute(delete(UserSession).where(UserSession.user_id == user.id))
    start_session(db, conf, user, response)
    return me_out(db, conf, user)


@router.post("/verify", status_code=204)
def verify(body: Verify, request: Request, db: Db, conf: Conf) -> None:
    hit(db, f"reset:{client_ip(request, conf)}", conf.login_attempts_per_minute)
    use_link(db, body.token, "verify").verified_at = now()
    db.commit()


@router.post("/verify/send", status_code=204)
def verify_send(body: LangIn, db: Db, conf: Conf, user: Me, tasks: BackgroundTasks) -> None:
    if not conf.mail_enabled:
        raise error(503, "no-mail")
    hit(db, f"mail:{user.id}", 3, 3600)
    send_verify(db, conf, tasks, user, body.lang)


@router.put("/password")
def change_password(body: ChangePassword, response: Response, db: Db, conf: Conf, user: Me) -> MeOut:
    """Signs out every other device."""
    hit(db, f"login:{token_hash(user.email).hex()[:32]}", conf.login_attempts_per_minute)
    try:
        hasher.verify(user.password_hash, body.current)
    except (VerificationError, InvalidHashError):
        raise error(403, "wrong-password") from None
    check_password(body.password, user.email)
    user.password_hash = hasher.hash(body.password)
    db.execute(delete(UserSession).where(UserSession.user_id == user.id))
    start_session(db, conf, user, response)
    return me_out(db, conf, user)


@router.post("/login")
def login(body: Login, request: Request, response: Response, db: Db, conf: Conf) -> MeOut:
    email = body.email.lower()
    hit(db, f"login:{client_ip(request, conf)}", conf.login_attempts_per_minute)
    hit(db, f"login:{token_hash(email).hex()[:32]}", conf.login_attempts_per_minute)
    user = db.scalar(select(User).where(User.email == email))
    try:
        hasher.verify(user.password_hash if user else _DUMMY, body.password)
    except (VerificationError, InvalidHashError):
        raise error(401, "invalid-credentials") from None
    if user is None:
        raise error(401, "invalid-credentials")
    if hasher.check_needs_rehash(user.password_hash):
        user.password_hash = hasher.hash(body.password)
    start_session(db, conf, user, response)
    return me_out(db, conf, user)


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, db: Db) -> None:
    if token := request.cookies.get(COOKIE):
        db.execute(delete(UserSession).where(UserSession.token_hash == token_hash(token)))
        db.commit()
    response.delete_cookie(COOKIE, path="/")


@router.get("/me")
def me(db: Db, conf: Conf, user: MaybeMe) -> MeOut | None:
    return me_out(db, conf, user) if user else None


@router.delete("/me", status_code=204)
def delete_me(response: Response, db: Db, user: Me, store: Store) -> None:
    """Remove the account and everything it owns, files included."""
    keys = list(db.scalars(select(Asset.storage_key).where(Asset.owner_id == user.id)))
    jobs = list(db.scalars(select(Job.id).where(Job.user_id == user.id)))
    db.delete(user)
    db.commit()
    for k in keys:
        store.delete(k)
    for j in jobs:
        store.delete_prefix(f"jobs/{j}")
    response.delete_cookie(COOKIE, path="/")


@router.get("/me/export")
def export_me(db: Db, user: Me) -> dict[str, Any]:
    """Everything stored about the account except the audio files, which have their own download."""

    def when(d: datetime) -> str:
        return d.isoformat()

    profile = db.get(Profile, user.id)
    projects = []
    for p in db.scalars(select(Project).where(Project.owner_id == user.id)):
        rev = db.get(ProjectRevision, (p.id, p.revision))
        projects.append(
            {"id": p.id, "name": p.name, "revision": p.revision, "document": rev and rev.document}
        )
    return {
        "account": {
            "email": user.email,
            "name": profile.display_name if profile else "",
            "createdAt": when(user.created_at),
        },
        "projects": projects,
        "recordings": [
            {"id": a.id, "name": a.name, "bytes": a.size, "createdAt": when(a.created_at)}
            for a in db.scalars(select(Asset).where(Asset.owner_id == user.id))
        ],
        "practice": [
            {"kind": r.kind, "data": r.data}
            for r in db.scalars(select(PracticeRow).where(PracticeRow.user_id == user.id))
        ],
        "sharedPresets": [
            {"name": s.name, "effects": s.effects}
            for s in db.scalars(select(SharedPreset).where(SharedPreset.author_id == user.id))
        ],
        "sharedWithMe": list(
            db.scalars(
                select(ProjectAsset.project_id).where(ProjectAsset.asset_owner_id == user.id).distinct()
            )
        ),
    }

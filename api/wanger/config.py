from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Everything comes from `WANGER_*` environment variables or an `.env` file. No secret has a default."""

    model_config = SettingsConfigDict(env_prefix="WANGER_", env_file=".env", extra="ignore")

    database_url: str = "sqlite:///data/wanger.db"
    storage_dir: Path = Path("data/assets")
    web_dir: Path | None = None  # serve the built web app from the same origin when set
    allowed_origins: list[str] = Field(default_factory=list)
    secure_cookies: bool = True  # set to false only for http://localhost
    trust_proxy: bool = False  # read the client address from X-Forwarded-For (only behind your own proxy)

    registration: bool = True
    session_days: int = 30
    login_attempts_per_minute: int = 10

    # Email is only for password resets and address checks. Any SMTP provider works; without it both are off.
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_security: Literal["starttls", "tls", "none"] = "starttls"
    smtp_user: str = ""
    smtp_password: SecretStr = SecretStr("")
    mail_from: str = ""
    public_url: str = ""  # address of the web app, used in links; never taken from the request
    admin_emails: list[str] = Field(default_factory=list)  # may review reported presets once verified

    # Shown on the privacy page, so people know who runs this server
    operator_name: str = ""
    operator_contact: str = ""

    max_upload_bytes: int = 400 * 1024 * 1024
    max_document_bytes: int = 8 * 1024 * 1024
    user_quota_bytes: int = 2 * 1024**3
    keep_revisions: int = 20

    worker_threads: int = 1  # 0 when a separate `python -m wanger.worker` runs
    job_result_hours: int = 24
    max_jobs_per_user: int = 3
    stems_model: str = "htdemucs"

    ai_base_url: str = ""
    ai_model: str = ""
    ai_api_key: SecretStr = SecretStr("")
    ai_daily_limit: int = 50

    @property
    def mail_enabled(self) -> bool:
        return bool(self.smtp_host and self.mail_from and self.public_url)


@lru_cache
def get_settings() -> Settings:
    return Settings()

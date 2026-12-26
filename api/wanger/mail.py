"""Plain-text mail through any SMTP server. No provider is required or preferred."""

import logging
import smtplib
import ssl
from email.message import EmailMessage

from .config import Settings

log = logging.getLogger("wanger.mail")

TEXT = {
    ("reset", "en"): (
        "Reset your Wanger Guitar password",
        "Open this link within one hour to choose a new password:\n\n{link}\n\n"
        "If you did not ask for this, ignore this message. Your password stays the same.\n",
    ),
    ("reset", "fa"): (
        "تغییر رمز عبور ونگر گیتار",
        "برای انتخاب رمز تازه، تا یک ساعت این پیوند را باز کنید:\n\n{link}\n\n"
        "اگر شما درخواست نداده‌اید، این پیام را نادیده بگیرید. رمز شما تغییر نمی‌کند.\n",
    ),
    ("verify", "en"): (
        "Confirm your email for Wanger Guitar",
        "Open this link within one day to confirm your address:\n\n{link}\n\n"
        "If you did not create an account, ignore this message.\n",
    ),
    ("verify", "fa"): (
        "تأیید ایمیل ونگر گیتار",
        "برای تأیید نشانی، تا یک روز این پیوند را باز کنید:\n\n{link}\n\n"
        "اگر حسابی نساخته‌اید، این پیام را نادیده بگیرید.\n",
    ),
}


def send_link(conf: Settings, to: str, purpose: str, lang: str, token: str) -> None:
    """Runs after the reply is sent. A failure is logged without the address or the link."""
    subject, body = TEXT[(purpose, lang)]
    m = EmailMessage()
    m["Subject"] = subject
    m["From"] = conf.mail_from
    m["To"] = to
    # the token is in the fragment, which browsers do not send to servers or put in referrers
    m.set_content(body.format(link=f"{conf.public_url.rstrip('/')}/account/{purpose}#{token}"))
    try:
        ctx = ssl.create_default_context()
        if conf.smtp_security == "tls":
            smtp: smtplib.SMTP = smtplib.SMTP_SSL(conf.smtp_host, conf.smtp_port, timeout=20, context=ctx)
        else:
            smtp = smtplib.SMTP(conf.smtp_host, conf.smtp_port, timeout=20)
        with smtp:
            if conf.smtp_security == "starttls":
                smtp.starttls(context=ctx)
            if conf.smtp_user:
                smtp.login(conf.smtp_user, conf.smtp_password.get_secret_value())
            smtp.send_message(m)
    except (OSError, smtplib.SMTPException) as e:
        log.error("could not send a %s mail: %s", purpose, type(e).__name__)

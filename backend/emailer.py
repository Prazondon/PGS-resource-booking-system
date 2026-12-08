import logging
import smtplib
import ssl
import threading
from email.message import EmailMessage
from . import config

log = logging.getLogger("uvicorn.error")


def send_now(to: str, subject: str, body: str) -> tuple[bool, str]:
    if config.EMAIL_PROVIDER != "smtp":
        detail = "Real email delivery requires EMAIL_PROVIDER=smtp."
        log.error("Email to %s was not sent: %s", to, detail)
        return False, detail
    if not config.SMTP_USER or not config.SMTP_PASSWORD:
        detail = "Configure SMTP_USER and SMTP_PASSWORD to send email through SMTP."
        log.error("Email to %s was not sent: %s", to, detail)
        return False, detail
    try:
        msg = EmailMessage()
        msg["From"] = config.SMTP_FROM or config.SMTP_USER
        msg["To"] = to
        msg["Subject"] = subject
        msg.set_content(body)
        ctx = ssl.create_default_context()
        if config.SMTP_SECURITY == "ssl":
            server = smtplib.SMTP_SSL(config.SMTP_HOST, config.SMTP_PORT, context=ctx, timeout=20)
        else:
            server = smtplib.SMTP(config.SMTP_HOST, config.SMTP_PORT, timeout=20)
            server.starttls(context=ctx)
        with server:
            server.login(config.SMTP_USER, config.SMTP_PASSWORD)
            server.send_message(msg)
        log.info("Email sent to %s: %s", to, subject)
        return True, "Sent."
    except Exception as e:  # never let email problems break a booking
        log.error("Email to %s failed: %s", to, e)
        return False, str(e)


def send_async(to: str, subject: str, body: str):
    threading.Thread(target=send_now, args=(to, subject, body), daemon=True).start()
import logging
import re
import threading
import httpx
from . import config

log = logging.getLogger("uvicorn.error")


def normalize_phone(raw: str) -> str:
    """98XXXXXXXX -> +97798XXXXXXXX. Other international numbers must start with + or 00."""
    s = re.sub(r"[\s\-().]", "", raw or "")
    if re.fullmatch(r"9[78]\d{8}", s):
        s = "+977" + s
    elif s.startswith("00"):
        s = "+" + s[2:]
    elif re.fullmatch(r"977\d{10}", s):
        s = "+" + s
    if not re.fullmatch(r"\+\d{8,15}", s):
        raise ValueError("Enter a valid mobile number, e.g. 98XXXXXXXX or +97798XXXXXXXX")
    return s


def _local(phone: str) -> str:
    """Nepali gateways usually want the 10-digit local number."""
    return phone[4:] if phone.startswith("+977") else phone.lstrip("+")

def _err(r) -> str:
    try:
        j = r.json()
        return f"{j.get('code', r.status_code)}: {j.get('message') or j.get('error') or r.text[:200]}"
    except Exception:
        return f"HTTP {r.status_code}: {r.text[:200]}"


def send_now(phone: str, text: str) -> tuple[bool, str]:
    p = config.SMS_PROVIDER
    try:
        if p == "twilio":
            sid = config.TWILIO_ACCOUNT_SID
            r = httpx.post(f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json",
                           auth=(sid, config.TWILIO_AUTH_TOKEN),
                           data={"From": config.TWILIO_FROM, "To": phone, "Body": text}, timeout=15)
        elif p == "sparrow":
            r = httpx.post("https://api.sparrowsms.com/v2/sms/",
                           data={"token": config.SMS_TOKEN, "from": config.SMS_SENDER,
                                 "to": _local(phone), "text": text}, timeout=15)
        elif p == "aakash":
            r = httpx.post("https://sms.aakashsms.com/sms/v3/send",
                           data={"auth_token": config.SMS_TOKEN, "to": _local(phone), "text": text}, timeout=15)
        else:
            print(f"[SMS console -> {phone}] {text}", flush=True)
            return True, "Printed to the server log (SMS_PROVIDER=console)."
        if r.status_code >= 400:
            msg = _err(r)
            log.error("SMS to %s via %s failed: %s", phone, p, msg)
            return False, msg
        log.info("SMS sent to %s via %s: %s", phone, p, r.text[:200])
        return True, r.text[:200]
    except Exception as e:  # never let SMS problems break a booking
        log.error("SMS to %s failed: %s", phone, e)
        return False, str(e)

    
def send_async(phone: str, text: str):
    threading.Thread(target=send_now, args=(phone, text), daemon=True).start()
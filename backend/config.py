import os
from zoneinfo import ZoneInfo
from dotenv import load_dotenv

load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL", "postgresql+psycopg2://crbms:crbms@localhost:5432/crbms")
SECRET_KEY = os.getenv("SECRET_KEY", "dev-secret")
TOKEN_MINUTES = 60 * 12
TZ = ZoneInfo(os.getenv("APP_TIMEZONE", "Asia/Kathmandu"))

# Email delivery uses SMTP; configure credentials through environment variables.
EMAIL_PROVIDER = os.getenv("EMAIL_PROVIDER", "smtp").lower()
SMTP_HOST = os.getenv("SMTP_HOST", "smtp.gmail.com")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
SMTP_FROM = os.getenv("SMTP_FROM", "")
SMTP_SECURITY = os.getenv("SMTP_SECURITY", "starttls").lower()  # starttls (port 587) | ssl (port 465)
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session
from .. import config, emailer
from ..database import get_db
from ..deps import current_user
from ..models import User
from ..schemas import RegisterIn, LoginIn, ProfileIn
from ..security import hash_password, verify_password, create_token

router = APIRouter(prefix="/api/auth", tags=["auth"])


def user_out(u: User):
    return {"id": u.id, "name": u.name, "email": u.email, "role": u.role}


@router.post("/register")
def register(data: RegisterIn, db: Session = Depends(get_db)):
    if db.scalar(select(User).where(User.email == data.email.lower())):
        raise HTTPException(400, "Email already registered.")
    u = User(name=data.name, email=data.email.lower(),
             password_hash=hash_password(data.password), role="student")
    db.add(u)
    db.commit()
    return {"access_token": create_token(u.id), "user": user_out(u)}


@router.post("/login")
def login(data: LoginIn, db: Session = Depends(get_db)):
    u = db.scalar(select(User).where(User.email == data.email.lower()))
    if not u or not verify_password(data.password, u.password_hash):
        raise HTTPException(401, "Wrong email or password.")
    return {"access_token": create_token(u.id), "user": user_out(u)}


@router.get("/me")
def me(user: User = Depends(current_user)):
    return user_out(user)


@router.put("/me")
def update_me(data: ProfileIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    user.name = data.name
    db.commit()
    return user_out(user)


@router.post("/me/test-email")
def test_email(user: User = Depends(current_user)):
    ok, info = emailer.send_now(user.email, "PGS: test email",
                                f"Hello {user.name},\n\nThis is a test email from the PGS Resource Booking System.")
    if not ok:
        raise HTTPException(502, f"Email failed: {info}")
    return {"ok": True, "provider": config.EMAIL_PROVIDER, "detail": info}
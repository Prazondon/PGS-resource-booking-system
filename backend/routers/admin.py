from collections import Counter
from datetime import datetime, time, timedelta
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, func, extract, and_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from ..config import TZ
from ..database import get_db
from ..deps import admin_only
from ..models import Booking, Resource, User
from ..schemas import RejectIn, AdminUserIn, RoleIn
from ..security import hash_password
from .bookings import booking_out
from .auth import user_out
from .. import services

# Every route in this file is for administrators only.
router = APIRouter(prefix="/api/admin", tags=["admin"], dependencies=[Depends(admin_only)])


# ---------- booking requests ----------
@router.get("/bookings")
def queue(status: str = "review", db: Session = Depends(get_db)):
    if status == "review":
        q = select(Booking).where(Booking.status.in_(("pending", "conflict_review"))).order_by(Booking.start_time)
    elif status == "all":
        q = select(Booking).order_by(Booking.start_time.desc()).limit(200)
    else:
        q = select(Booking).where(Booking.status == status).order_by(Booking.start_time)
    return [booking_out(b) for b in db.scalars(q)]


@router.post("/bookings/{bid}/approve")
def approve(bid: int, db: Session = Depends(get_db)):
    b = db.get(Booking, bid)
    if not b or b.status not in ("pending", "conflict_review"):
        raise HTTPException(400, "This booking is not waiting for a decision.")

    # Faculty academic priority: overlapping student bookings give way.
    bumped = []
    if b.status == "conflict_review":
        for c in services.overlapping(db, b.resource_id, b.start_time, b.end_time, exclude_id=b.id):
            c.status = "bumped"
            bumped.append(c)

    b.status = "approved"
    try:
        db.flush()  # the database overlap rule has the final say
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Another active booking still overlaps this slot.")

    for c in bumped:
        alt = services.suggest(db, c.resource, c.start_time, c.end_time)
        hint = f" Free alternative: {alt[0]['start_local'].replace('T', ' ')}." if alt else ""
        services.notify(
            db, c.user_id,
            f"Your booking for {c.resource.name} was moved aside for a faculty academic session.{hint}",
            email_subject="Your booking was moved")

    services.notify(db, b.user_id, services.confirmed_text(b), email_subject="Booking confirmed")
    db.commit()  # emails are sent only after this commit succeeds
    return booking_out(b)


@router.post("/bookings/{bid}/reject")
def reject(bid: int, data: RejectIn, db: Session = Depends(get_db)):
    b = db.get(Booking, bid)
    if not b or b.status not in ("pending", "conflict_review"):
        raise HTTPException(400, "This booking is not waiting for a decision.")
    b.status = "rejected"
    services.notify(
        db, b.user_id,
        f"Your booking for {b.resource.name} was rejected. {data.reason}".strip(),
        email_subject="Booking rejected")
    db.commit()
    return booking_out(b)


# ---------- reports ----------
@router.get("/stats")
def stats(db: Session = Depends(get_db)):
    by_status = {s: n for s, n in db.execute(select(Booking.status, func.count()).group_by(Booking.status))}
    used = ("checked_in", "completed")

    rows = db.execute(
        select(Resource.name, Resource.category, func.count(Booking.id),
               func.coalesce(func.sum(extract("epoch", Booking.end_time - Booking.start_time)) / 3600, 0))
        .outerjoin(Booking, and_(Booking.resource_id == Resource.id, Booking.status.in_(used)))
        .group_by(Resource.id)
        .order_by(func.count(Booking.id).desc()))

    finished = sum(by_status.get(s, 0) for s in (*used, "no_show"))

    # bookings per day, last 14 days
    today = services.now().astimezone(TZ).date()
    since = datetime.combine(today - timedelta(days=13), time.min, tzinfo=TZ)
    starts = db.scalars(select(Booking.start_time).where(
        Booking.start_time >= since,
        Booking.status.notin_(("cancelled", "rejected", "expired"))))
    per_day = Counter(s.astimezone(TZ).date() for s in starts)
    daily = [{"day": (today - timedelta(days=i)).isoformat(),
              "count": per_day.get(today - timedelta(days=i), 0)} for i in range(13, -1, -1)]

    return {
        "by_status": by_status,
        "total": sum(by_status.values()),
        "waiting": by_status.get("pending", 0) + by_status.get("conflict_review", 0),
        "no_show_rate": round(by_status.get("no_show", 0) / finished * 100, 1) if finished else 0,
        "daily": daily,
        "usage": [{"resource": n, "category": c, "bookings": k, "hours": round(float(h), 1)}
                  for n, c, k, h in rows],
    }


# ---------- users ----------
@router.get("/users")
def users(db: Session = Depends(get_db)):
    return [user_out(u) for u in db.scalars(select(User).order_by(User.role, User.name))]


@router.post("/users")
def create_user(data: AdminUserIn, db: Session = Depends(get_db)):
    if db.scalar(select(User).where(User.email == data.email.lower())):
        raise HTTPException(400, "Email already registered.")
    u = User(name=data.name, email=data.email.lower(),
             password_hash=hash_password(data.password), role=data.role)
    db.add(u)
    db.commit()
    return user_out(u)


@router.put("/users/{uid}/role")
def set_role(uid: int, data: RoleIn, db: Session = Depends(get_db), me: User = Depends(admin_only)):
    u = db.get(User, uid)
    if not u:
        raise HTTPException(404, "User not found.")
    if u.id == me.id:
        raise HTTPException(400, "You cannot change your own role.")
    u.role = data.role
    db.commit()
    return user_out(u)
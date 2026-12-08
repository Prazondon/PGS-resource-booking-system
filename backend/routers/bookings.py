from datetime import timedelta
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session
from ..database import get_db
from ..deps import current_user
from ..models import Booking, Notification, User
from ..schemas import BookingIn, BookingChange
from .. import services

router = APIRouter(prefix="/api", tags=["bookings"])


def booking_out(b: Booking):
    return {"id": b.id, "resource_id": b.resource_id, "resource_name": b.resource.name,
            "resource_category": b.resource.category,
            "user_id": b.user_id, "user_name": b.user.name, "user_role": b.user.role,
            "start_time": b.start_time.isoformat(), "end_time": b.end_time.isoformat(),
            "created_at": b.created_at.isoformat(),
            "purpose": b.purpose, "is_academic": b.is_academic, "status": b.status,
            "checked_in_at": b.checked_in_at.isoformat() if b.checked_in_at else None,
            "conflicts_with_id": b.conflicts_with_id}


def _own(db, user, bid) -> Booking:
    b = db.get(Booking, bid)
    if not b:
        raise HTTPException(404, "Booking not found.")
    if b.user_id != user.id and user.role != "admin":
        raise HTTPException(403, "Not your booking.")
    return b


@router.post("/bookings")
def create(data: BookingIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    return booking_out(services.create_booking(db, user, data))


@router.get("/bookings/mine")
def mine(db: Session = Depends(get_db), user: User = Depends(current_user)):
    q = select(Booking).where(Booking.user_id == user.id).order_by(Booking.start_time.desc())
    return [booking_out(b) for b in db.scalars(q)]


@router.put("/bookings/{bid}")
def change(bid: int, data: BookingChange, db: Session = Depends(get_db), user: User = Depends(current_user)):
    b = _own(db, user, bid)
    return booking_out(services.change_booking(db, user, b, data.start_time, data.end_time))


@router.post("/bookings/{bid}/cancel")
def cancel(bid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    b = _own(db, user, bid)
    if b.status not in ("pending", "approved", "conflict_review"):
        raise HTTPException(400, f"A {b.status} booking cannot be cancelled.")
    b.status = "cancelled"
    db.commit()
    return booking_out(b)


@router.post("/bookings/{bid}/checkin")
def checkin(bid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    b = _own(db, user, bid)
    n = services.now()
    grace = timedelta(minutes=b.resource.checkin_grace_minutes)
    if b.status != "approved":
        raise HTTPException(400, "Only approved bookings can be checked in.")
    if n < b.start_time - timedelta(minutes=10):
        raise HTTPException(400, "Check-in opens 10 minutes before the start time.")
    if n > b.start_time + grace:
        raise HTTPException(400, "The check-in window has closed.")
    b.status, b.checked_in_at = "checked_in", n
    db.commit()
    return booking_out(b)


@router.get("/notifications")
def notifications(db: Session = Depends(get_db), user: User = Depends(current_user)):
    rows = list(db.scalars(select(Notification).where(Notification.user_id == user.id)
                           .order_by(Notification.created_at.desc()).limit(30)))
    return {"unread": sum(1 for n in rows if not n.is_read),
            "items": [{"id": n.id, "message": n.message, "is_read": n.is_read,
                       "created_at": n.created_at.isoformat()} for n in rows]}


@router.post("/notifications/read-all")
def read_all(db: Session = Depends(get_db), user: User = Depends(current_user)):
    for n in db.scalars(select(Notification).where(Notification.user_id == user.id, Notification.is_read == False)):  # noqa: E712
        n.is_read = True
    db.commit()
    return {"ok": True}
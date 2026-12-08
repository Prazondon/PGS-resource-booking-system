"""Booking rules. The database exclusion constraint is the final guard against overlaps."""
from datetime import datetime, timedelta, timezone, date, time
from fastapi import HTTPException
from sqlalchemy import select, event
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from .categories import approval_needed
from .config import TZ
from .models import Booking, Resource, User, Notification
from .emailer import send_async

ACTIVE = ("pending", "approved", "checked_in")


def now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(d): return d.astimezone(TZ).isoformat()
def _loc(d): return d.astimezone(TZ).strftime("%Y-%m-%dT%H:%M")


def _ceil5(d: datetime) -> datetime:
    d = d.replace(second=0, microsecond=0) + timedelta(minutes=1)
    return d + timedelta(minutes=(5 - d.minute % 5) % 5)


# ---------- notifications (in-app + email) ----------
# Emails are queued on the session and only sent after the transaction commits,
# so a rolled-back booking never produces an email.
@event.listens_for(Session, "after_commit")
def _send_queued_email(session):
    for to, subject, body in session.info.pop("emails", []):
        send_async(to, subject, body)


@event.listens_for(Session, "after_rollback")
def _drop_queued_email(session):
    session.info.pop("emails", None)


def notify(db: Session, user_id: int, message: str, email_subject: str | None = None):
    db.add(Notification(user_id=user_id, message=message))
    if email_subject:
        user = db.get(User, user_id)
        if user and user.email:
            body = (f"Hello {user.name},\n\n{message}\n\n"
                    "Presidential Graduate School - Resource Booking System")
            db.info.setdefault("emails", []).append((user.email, f"PGS: {email_subject}", body))


def notify_admins(db: Session, message: str):
    for a in db.scalars(select(User).where(User.role == "admin")):
        notify(db, a.id, message)


def when(b: Booking) -> str:
    s, e = b.start_time.astimezone(TZ), b.end_time.astimezone(TZ)
    return f"{s:%d %b %Y}, {s:%H:%M}-{e:%H:%M}"


def confirmed_text(b: Booking) -> str:
    return f"Your booking for {b.resource.name} on {when(b)} is confirmed."



# ---------- availability ----------
def overlapping(db: Session, resource_id: int, start, end, exclude_id=None):
    q = select(Booking).where(Booking.resource_id == resource_id, Booking.status.in_(ACTIVE),
                              Booking.start_time < end, Booking.end_time > start)
    if exclude_id:
        q = q.where(Booking.id != exclude_id)
    return list(db.scalars(q))


def free_gaps(db: Session, res: Resource, day: date, exclude_id=None):
    open_dt = datetime.combine(day, time(res.open_hour), tzinfo=TZ)
    close_dt = datetime.combine(day, time(res.close_hour), tzinfo=TZ)
    cursor = max(open_dt, _ceil5(now()))
    q = select(Booking).where(Booking.resource_id == res.id, Booking.status.in_(ACTIVE),
                              Booking.start_time < close_dt, Booking.end_time > open_dt
                              ).order_by(Booking.start_time)
    if exclude_id:
        q = q.where(Booking.id != exclude_id)
    gaps = []
    for b in db.scalars(q):
        if b.start_time > cursor:
            gaps.append((cursor, b.start_time))
        cursor = max(cursor, b.end_time)
    if cursor < close_dt:
        gaps.append((cursor, close_dt))
    return gaps


def gap_dicts(gaps):
    return [{"start": _iso(a), "end": _iso(b), "start_local": _loc(a), "end_local": _loc(b)}
            for a, b in gaps]


def day_bookings(db: Session, res: Resource, day: date, user: User):
    """Busy blocks for the timeline. Other people's names are never exposed."""
    start = datetime.combine(day, time.min, tzinfo=TZ)
    end = start + timedelta(days=1)
    q = select(Booking).where(Booking.resource_id == res.id, Booking.status.in_(ACTIVE),
                              Booking.start_time < end, Booking.end_time > start
                              ).order_by(Booking.start_time)
    return [{"start_local": _loc(b.start_time), "end_local": _loc(b.end_time),
             "status": b.status, "mine": b.user_id == user.id} for b in db.scalars(q)]


def suggest(db: Session, res: Resource, start, end, exclude_id=None):
    need = end - start
    day = start.astimezone(TZ).date()
    out = []
    for i in range(3):
        for a, b in free_gaps(db, res, day + timedelta(days=i), exclude_id):
            if b - a >= need:
                out.append((a, a + need))
    return gap_dicts(out[:5])


def conflict(db, res, start, end, exclude_id=None):
    return HTTPException(409, {"message": "That time slot is already taken.",
                               "suggestions": suggest(db, res, start, end, exclude_id)})


# ---------- rules ----------
def check_rules(res: Resource, user: User, start, end, allow_past=False):
    n = now()
    if end <= start:
        raise HTTPException(400, "End time must be after start time.")
    if not allow_past and start < n:
        raise HTTPException(400, "You cannot book a time in the past.")
    s, e = start.astimezone(TZ), end.astimezone(TZ)
    closing = s.replace(hour=res.close_hour, minute=0, second=0, microsecond=0)
    if s.date() != e.date() or s.hour < res.open_hour or e > closing:
        raise HTTPException(400, f"{res.name} can only be booked between "
                                 f"{res.open_hour:02d}:00 and {res.close_hour:02d}:00 on a single day.")
    if user.role == "admin":
        return
    if (end - start) > timedelta(minutes=res.max_duration_minutes):
        raise HTTPException(400, f"Maximum booking length is {res.max_duration_minutes} minutes.")
    limit = res.faculty_advance_days if user.role == "faculty" else res.student_advance_days
    if not allow_past and (start - n) > timedelta(days=limit):
        raise HTTPException(400, f"You can only book up to {limit} days ahead.")


# ---------- booking actions ----------
def create_booking(db: Session, user: User, data) -> Booking:
    res = db.get(Resource, data.resource_id)
    if not res or not res.is_active:
        raise HTTPException(404, "Resource not found.")
    check_rules(res, user, data.start_time, data.end_time)

    clashes = overlapping(db, res.id, data.start_time, data.end_time)
    # Equipment (and any resource flagged) needs approval. Admins' own bookings are confirmed at once.
    status = "approved" if (not approval_needed(res) or user.role == "admin") else "pending"
    conflicts_with = None

    if clashes:
        faculty_priority = (user.role == "faculty" and data.is_academic and
                            all(c.user.role == "student" and c.start_time > now() for c in clashes))
        if not faculty_priority:
            raise conflict(db, res, data.start_time, data.end_time)
        status, conflicts_with = "conflict_review", clashes[0].id
        notify_admins(db, f"Faculty priority request for {res.name} conflicts with a student booking. Review needed.")

    b = Booking(resource_id=res.id, user_id=user.id, start_time=data.start_time, end_time=data.end_time,
                purpose=data.purpose, is_academic=data.is_academic, status=status,
                conflicts_with_id=conflicts_with)
    db.add(b)
    try:
        db.commit()  # the exclusion constraint rejects the loser of a simultaneous click
    except IntegrityError:
        db.rollback()
        raise conflict(db, res, data.start_time, data.end_time)
    db.refresh(b)

    if status == "approved":
        notify(db, user.id, confirmed_text(b), email_subject="Booking confirmed")
    elif status == "pending":
        notify(db, user.id, f"Your request for {res.name} ({when(b)}) is waiting for administrator approval.")
        notify_admins(db, f"New booking request for {res.name} from {user.name}.")
    db.commit()
    return b


def change_booking(db: Session, user: User, b: Booking, start, end) -> Booking:
    if user.role != "admin" and b.user_id != user.id:
        raise HTTPException(403, "Not your booking.")
    if b.status not in ("pending", "approved", "checked_in"):
        raise HTTPException(400, f"A {b.status} booking cannot be changed.")
    if b.status == "checked_in" and start != b.start_time:
        raise HTTPException(400, "A booking in progress can only be extended.")
    res = b.resource
    check_rules(res, b.user, start, end, allow_past=(b.status == "checked_in"))
    if overlapping(db, res.id, start, end, exclude_id=b.id):
        raise conflict(db, res, start, end, exclude_id=b.id)
    b.start_time, b.end_time = start, end
    if b.status == "approved" and approval_needed(res) and user.role != "admin":
        b.status = "pending"
        notify(db, user.id, confirmed_text(b), email_subject="Booking confirmed")
        notify_admins(db, f"A booking for {res.name} was changed and needs approval again.")
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise conflict(db, res, start, end, exclude_id=b.id)
    db.refresh(b)
    return b


def sweep():
    """Releases no-shows, expires stale requests, completes finished bookings."""
    from .database import SessionLocal
    with SessionLocal() as db:
        n = now()
        for b in db.scalars(select(Booking).where(Booking.status == "approved")):
            if b.start_time + timedelta(minutes=b.resource.checkin_grace_minutes) < n:
                b.status = "no_show"
                notify(db, b.user_id, f"You did not check in for {b.resource.name}; the booking was released as a no-show.")
        for b in db.scalars(select(Booking).where(Booking.status == "pending", Booking.start_time < n)):
            b.status = "expired"
            notify(db, b.user_id, f"Your request for {b.resource.name} expired before it was decided.")
        for b in db.scalars(select(Booking).where(Booking.status == "checked_in", Booking.end_time < n)):
            b.status = "completed"
        db.commit()
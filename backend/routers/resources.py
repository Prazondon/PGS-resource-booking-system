from datetime import date
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from ..categories import CATEGORIES, approval_needed
from ..database import get_db
from ..deps import current_user, admin_only
from ..models import Resource, Booking, User
from ..schemas import ResourceIn
from .. import services

router = APIRouter(prefix="/api", tags=["resources"])


def res_out(r: Resource, busy=frozenset()):
    d = {c.name: getattr(r, c.name) for c in Resource.__table__.columns}
    meta = CATEGORIES.get(r.category, {})
    d.update(category_label=meta.get("label", r.category.title()), icon=meta.get("icon", "📦"),
             approval_required=approval_needed(r), busy_now=r.id in busy)
    return d


@router.get("/categories")
def categories(db: Session = Depends(get_db), _: User = Depends(current_user)):
    counts = dict(db.execute(select(Resource.category, func.count())
                             .where(Resource.is_active == True)  # noqa: E712
                             .group_by(Resource.category)).all())
    return [{"key": k, "label": v["label"], "icon": v["icon"], "description": v["description"],
             "requires_approval": v["requires_approval"], "count": counts.get(k, 0)}
            for k, v in CATEGORIES.items()]


@router.get("/resources")
def list_resources(category: str | None = None, q: str | None = None,
                   db: Session = Depends(get_db), user: User = Depends(current_user)):
    query = select(Resource).order_by(Resource.category, Resource.name)
    if user.role != "admin":
        query = query.where(Resource.is_active == True)  # noqa: E712
    if category:
        query = query.where(Resource.category == category)
    if q:
        like = f"%{q.strip()}%"
        query = query.where(Resource.name.ilike(like) | Resource.location.ilike(like))
    n = services.now()
    busy = set(db.scalars(select(Booking.resource_id).where(
        Booking.status.in_(services.ACTIVE), Booking.start_time <= n, Booking.end_time > n)))
    return [res_out(r, busy) for r in db.scalars(query)]


@router.get("/resources/{rid}/availability")
def availability(rid: int, day: date, db: Session = Depends(get_db), user: User = Depends(current_user)):
    res = db.get(Resource, rid)
    if not res:
        raise HTTPException(404, "Resource not found.")
    return {"free": services.gap_dicts(services.free_gaps(db, res, day)),
            "booked": services.day_bookings(db, res, day, user)}


@router.post("/resources")
def create(data: ResourceIn, db: Session = Depends(get_db), _: User = Depends(admin_only)):
    if db.scalar(select(Resource).where(Resource.name == data.name)):
        raise HTTPException(400, "A resource with this name exists.")
    r = Resource(**data.model_dump())
    db.add(r)
    db.commit()
    return res_out(r)


@router.put("/resources/{rid}")
def update(rid: int, data: ResourceIn, db: Session = Depends(get_db), _: User = Depends(admin_only)):
    r = db.get(Resource, rid)
    if not r:
        raise HTTPException(404, "Resource not found.")
    clash = db.scalar(select(Resource).where(Resource.name == data.name, Resource.id != rid))
    if clash:
        raise HTTPException(400, "A resource with this name exists.")
    for k, v in data.model_dump().items():
        setattr(r, k, v)
    db.commit()
    return res_out(r)
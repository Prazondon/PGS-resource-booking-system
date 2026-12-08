from sqlalchemy import select
from .database import SessionLocal
from .migrate import run
from .models import User, Resource
from .security import hash_password

# (name, email, password, role, phone) - replace the demo phones with real numbers to test SMS
USERS = [("Admin", "admin@pgs.edu", "admin123", "admin"),
         ("Dr. Faculty", "faculty@pgs.edu", "faculty123", "faculty"),
         ("Sample Student", "student@pgs.edu", "student123", "student")]

RESOURCES = [
    dict(name="Classroom A101", category="classroom", location="Block A, 1st floor", capacity=40),
    dict(name="Classroom A102", category="classroom", location="Block A, 1st floor", capacity=35),
    dict(name="Computer Lab 1", category="classroom", location="Block B", capacity=30, requires_approval=True,
         description="30 workstations"),
    dict(name="Seminar Hall", category="hall", location="Main building", capacity=120, max_duration_minutes=240),
    dict(name="Auditorium", category="hall", location="Main building, ground floor", capacity=300,
         requires_approval=True, max_duration_minutes=300),
    dict(name="Meeting Room M1", category="hall", location="Admin block", capacity=10),
    dict(name="Projector (Epson)", category="equipment", location="Store room", capacity=1,
         requires_approval=True, max_duration_minutes=240),
    dict(name="Portable Speaker", category="equipment", location="Store room", capacity=1,
         requires_approval=True, max_duration_minutes=240),
    dict(name="DSLR Camera", category="equipment", location="Media office", capacity=1,
         requires_approval=True, max_duration_minutes=480),
]

run()
with SessionLocal() as db:
        for name, email, pw, role in USERS:
            if not db.scalar(select(User).where(User.email == email)):
                db.add(User(name=name, email=email, password_hash=hash_password(pw), role=role))
        db.commit()
print("Seeded.")
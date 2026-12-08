import asyncio
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from .database import Base, engine
from . import models  # noqa: F401
from .routers import auth, resources, bookings, admin
from . import services

# The rule: two active bookings for the same resource can never overlap.
CONSTRAINT_SQL = """
CREATE EXTENSION IF NOT EXISTS btree_gist;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'no_overlapping_active_bookings') THEN
    ALTER TABLE bookings ADD CONSTRAINT no_overlapping_active_bookings
      EXCLUDE USING gist (resource_id WITH =, tstzrange(start_time, end_time) WITH &&)
      WHERE (status IN ('pending', 'approved', 'checked_in'));
  END IF;
END $$;
"""


async def sweeper():
    while True:
        try:
            await asyncio.to_thread(services.sweep)
        except Exception as e:  # keep the loop alive
            print("sweep error:", e)
        await asyncio.sleep(60)


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(engine)
    with engine.begin() as conn:
        conn.execute(text(CONSTRAINT_SQL))
    task = asyncio.create_task(sweeper())
    yield
    task.cancel()


app = FastAPI(title="College Resource Booking System", lifespan=lifespan)
for r in (auth, resources, bookings, admin):
    app.include_router(r.router)

DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        if full_path.startswith("api"):
            raise HTTPException(404, "Not found")
        f = DIST / full_path
        return FileResponse(f if full_path and f.is_file() else DIST / "index.html")
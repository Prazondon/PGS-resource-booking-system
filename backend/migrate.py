from sqlalchemy import text
from .database import Base, engine
from . import models  # noqa: F401  (registers the tables)

MIGRATE_SQL = """
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone VARCHAR(20);
UPDATE resources SET category = 'classroom' WHERE category = 'laboratory';
UPDATE resources SET category = 'hall' WHERE category = 'meeting_room';
UPDATE resources SET requires_approval = TRUE WHERE category = 'equipment';
"""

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


def run():
    Base.metadata.create_all(engine)
    with engine.begin() as conn:
        conn.execute(text(MIGRATE_SQL))
        conn.execute(text(CONSTRAINT_SQL))
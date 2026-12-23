-- The site's own D1 store. The table names and shapes are fixed by
-- owner-accounts.md: the Studio inbox reads shipsite_contact_messages,
-- and the kit's aggregates land in shipsite_events.

CREATE TABLE IF NOT EXISTS shipsite_contact_messages (
  id TEXT PRIMARY KEY,
  path TEXT,
  payload TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS shipsite_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  path TEXT,
  props TEXT,
  sid TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

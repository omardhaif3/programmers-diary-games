CREATE TABLE matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'waiting',
  kind TEXT NOT NULL DEFAULT 'public',
  mode TEXT NOT NULL DEFAULT 'free',
  seed TEXT NOT NULL,
  p1_token TEXT NOT NULL,
  p1_city TEXT NOT NULL,
  p1_name TEXT,
  p1_answers TEXT NOT NULL DEFAULT '[null,null,null,null,null]',
  p1_score INTEGER NOT NULL DEFAULT 0,
  p1_last_seen INTEGER NOT NULL DEFAULT 0,
  p2_token TEXT,
  p2_city TEXT,
  p2_name TEXT,
  p2_answers TEXT NOT NULL DEFAULT '[null,null,null,null,null]',
  p2_score INTEGER NOT NULL DEFAULT 0,
  p2_last_seen INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER,
  date_key TEXT NOT NULL DEFAULT '',
  awarded INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX matches_status_kind_idx ON matches (status, kind, created_at);

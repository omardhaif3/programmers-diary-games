ALTER TABLE matches ADD COLUMN questions_json TEXT;
--> statement-breakpoint
ALTER TABLE matches ADD COLUMN questions_source TEXT;
--> statement-breakpoint
ALTER TABLE matches ADD COLUMN p1_seen_json TEXT NOT NULL DEFAULT '[]';
--> statement-breakpoint
CREATE TABLE question_sets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date_key TEXT,
  source TEXT NOT NULL,
  questions_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

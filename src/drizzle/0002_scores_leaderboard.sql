CREATE TABLE scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  city TEXT NOT NULL,
  name TEXT,
  score INTEGER NOT NULL,
  mode TEXT NOT NULL,
  date_key TEXT NOT NULL,
  dabs INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX scores_board_idx ON scores (date_key, mode, city, score);
--> statement-breakpoint
CREATE TABLE rare_answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  prompt_id TEXT NOT NULL,
  answer_norm TEXT NOT NULL,
  answer_text TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX rare_answers_key_idx ON rare_answers (prompt_id, answer_norm);
--> statement-breakpoint
DROP TABLE entry_details;
--> statement-breakpoint
DROP TABLE entries;

CREATE TABLE city_stats (
  city TEXT NOT NULL,
  date_key TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 0,
  correct INTEGER NOT NULL DEFAULT 0,
  games INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (city, date_key)
);
--> statement-breakpoint
CREATE TABLE city_players (
  city TEXT NOT NULL,
  date_key TEXT NOT NULL,
  token TEXT NOT NULL,
  PRIMARY KEY (city, date_key, token)
);
--> statement-breakpoint
INSERT INTO city_stats (city, date_key, points, correct, games, wins, updated_at)
SELECT city, 'all', points, 0, games, wins, updated_at FROM city_points;

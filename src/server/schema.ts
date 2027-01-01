import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// One row per submitted color-game result, for the by-city leaderboard.
export const scores = sqliteTable("scores", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  city: text("city").notNull(),
  name: text("name"),
  score: integer("score").notNull(),
  mode: text("mode", { enum: ["daily", "free"] }).notNull(),
  dateKey: text("date_key").notNull(),
  dabs: integer("dabs").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// How many players gave each answer to each rare-answer prompt, so rarity
// scoring can blend the authored common-answer bank with real answers.
export const rareAnswers = sqliteTable("rare_answers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  promptId: text("prompt_id").notNull(),
  answerNorm: text("answer_norm").notNull(),
  answerText: text("answer_text").notNull(),
  count: integer("count").notNull().default(1),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// One «أذكى مدينة» real-player match. A row starts as a waiting queue entry
// (public matchmaking or a private challenge code); when a second player
// joins it becomes a live match: both clients derive the same 5 questions
// from `seed` and run synchronized rounds from `startedAt`, polling this row
// for the opponent's city/name/score. Answers are JSON arrays of per-question
// points (null = not answered yet).
export const matches = sqliteTable("matches", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  code: text("code").notNull().unique(),
  status: text("status", { enum: ["waiting", "playing", "done", "cancelled"] })
    .notNull()
    .default("waiting"),
  kind: text("kind", { enum: ["public", "challenge"] }).notNull().default("public"),
  mode: text("mode", { enum: ["daily", "free"] }).notNull().default("free"),
  seed: text("seed").notNull(),
  p1Token: text("p1_token").notNull(),
  // Persistent identity for distinct-player stats; p1_token is per-tab session.
  p1StatsToken: text("p1_stats_token"),
  p1City: text("p1_city").notNull(),
  p1Name: text("p1_name"),
  p1Answers: text("p1_answers").notNull().default("[null,null,null,null,null]"),
  p1Score: integer("p1_score").notNull().default(0),
  p1LastSeen: integer("p1_last_seen").notNull().default(0),
  p2Token: text("p2_token"),
  p2StatsToken: text("p2_stats_token"),
  p2City: text("p2_city"),
  p2Name: text("p2_name"),
  p2Answers: text("p2_answers").notNull().default("[null,null,null,null,null]"),
  p2Score: integer("p2_score").notNull().default(0),
  p2LastSeen: integer("p2_last_seen").notNull().default(0),
  startedAt: integer("started_at"),
  // The match's 5 questions as JSON (AI-generated per match, the shared
  // daily set, or a rotating-bank pick) so both players answer the exact
  // same set. Null until generateQuestionSet attaches them.
  questionsJson: text("questions_json"),
  questionsSource: text("questions_source", { enum: ["ai", "bank"] }),
  // Creator's seen bank-question ids, so a bank fallback pick at join time
  // can avoid repeats for both players.
  p1SeenJson: text("p1_seen_json").notNull().default("[]"),
  dateKey: text("date_key").notNull().default(""),
  awarded: integer("awarded").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Generated «أذكى مدينة» question sets. Rows with a date_key are that
// day's shared daily set (one AI generation per day, reused by every daily
// match); rows without are per-match free sets, kept so the next AI
// generation can avoid repeating recent questions.
export const questionSets = sqliteTable("question_sets", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  dateKey: text("date_key"),
  source: text("source", { enum: ["ai", "bank"] }).notNull(),
  questionsJson: text("questions_json").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Per-city «أذكى مدينة» stats for the leaderboard: one row per city per
// scope — date_key is a local YYYY-MM-DD for the daily board, or 'all' for
// the all-time board. Tracks points, correct answers, games and wins.
export const cityStats = sqliteTable("city_stats", {
  city: text("city").notNull(),
  dateKey: text("date_key").notNull(),
  points: integer("points").notNull().default(0),
  correct: integer("correct").notNull().default(0),
  games: integer("games").notNull().default(0),
  wins: integer("wins").notNull().default(0),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Distinct players per city per scope (daily date_key or 'all'), so the
// leaderboard can show a real player count.
export const cityPlayers = sqliteTable("city_players", {
  city: text("city").notNull(),
  dateKey: text("date_key").notNull(),
  token: text("token").notNull(),
});

// Aggregate «أذكى مدينة» points per city for the city leaderboard.
export const cityPoints = sqliteTable("city_points", {
  city: text("city").primaryKey(),
  points: integer("points").notNull().default(0),
  games: integer("games").notNull().default(0),
  wins: integer("wins").notNull().default(0),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

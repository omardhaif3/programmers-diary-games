// Actions for «مدينتك أذكى؟» — daily games platform.
// «أذكى مدينة» questions are AI-generated fresh per match (one shared set
// per day in daily mode) via ctx.inference, stored on the match so both
// players answer the exact same set; a large rotating bank (questions.ts)
// is the fallback when generation is unavailable, picked avoiding every
// question either player has already seen.

import { defineAction, InferenceSchemaError, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { and, asc, desc, eq, isNull, lt, ne, or } from "drizzle-orm";
import * as schema from "./schema";
import {
  pickBankQuestions,
  shuffleOptions,
  type Category,
  type Question,
} from "./questions";

const scoreRow = z.object({
  id: z.number(),
  city: z.string(),
  name: z.string().nullable(),
  score: z.number(),
  dabs: z.number(),
  created_at: z.string(),
});

// ---- Shared shapes ----

const cityRow = z.object({
  city: z.string(),
  points: z.number(),
  correct: z.number(),
  players: z.number(),
  games: z.number(),
  wins: z.number(),
  winRate: z.number(),
});

const questionRow = z.object({
  id: z.string(),
  category: z.enum([
    "geography", "science", "history", "sports", "arts",
    "nature", "technology", "math", "food", "culture",
  ]),
  difficulty: z.enum(["easy", "medium", "hard"]),
  ar: z.string(),
  en: z.string(),
  optionsAr: z.array(z.string()),
  optionsEn: z.array(z.string()),
  correct: z.number(),
});

const matchJoinRequest = z.object({
  token: z.string().min(8).max(80),
  // Persistent identity for distinct-player stats (token itself is per-tab,
  // so two tabs of one browser can still match each other).
  statsToken: z.string().min(8).max(80).optional(),
  city: z.string().trim().min(1).max(60),
  name: z.string().trim().max(24).optional(),
  mode: z.enum(["daily", "free"]).default("free"),
  dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  // Bank-question ids this player has already seen, so fallback picks
  // never repeat a question for them.
  seenIds: z.array(z.string().max(40)).max(250).optional(),
});

const matchStateResponse = z.object({
  matchId: z.number().nullable(),
  code: z.string().nullable(),
  status: z.enum(["waiting", "playing", "done", "cancelled", "none"]),
  kind: z.enum(["public", "challenge"]).nullable(),
  mode: z.enum(["daily", "free"]).nullable(),
  seed: z.string().nullable(),
  startedAt: z.number().nullable(),
  serverNow: z.number(),
  opponentCity: z.string().nullable(),
  opponentName: z.string().nullable(),
  opponentScore: z.number(),
  opponentAnswers: z.array(z.number().nullable()),
  opponentLastSeen: z.number(),
  myScore: z.number(),
  myAnswers: z.array(z.number().nullable()),
  awarded: z.boolean(),
  // The match's 5 questions (same for both players), empty until the
  // AI/bank set is attached by generateQuestionSet.
  questions: z.array(questionRow),
  questionsSource: z.enum(["ai", "bank"]).nullable(),
  // Live presence hints for the searching screen.
  playersOnline: z.number(),
  searchingCount: z.number(),
  queuePosition: z.number(),
});

// Synchronized rounds: 10s to answer + 3.5s reveal, 5 questions.
const ANSWER_MS = 10_000;
const ROUND_MS = 13_500;
const TOTAL_MS = ROUND_MS * 5;
// VS countdown after pairing. 5s (not 3.5s) so the waiting player — who
// learns about the match on their next poll — never loses Q1 time to
// network/storage latency.
const COUNTDOWN_MS = 5_000;
// When the second player joins before the question set is attached, the
// VS countdown stretches to this long; attaching pulls the start back to
// attach-time + 2.5s so both clients sync on the same questions.
const QUESTIONS_WAIT_MS = 20_000;
// A waiting entry stays matchable only while its owner keeps polling
// (lastSeen), not for a fixed window after creation: an actively searching
// player never expires, a closed tab drops out of the queue quickly.
// Challenge rooms get longer because the creator may switch apps to share
// the code while the page is backgrounded.
const PUBLIC_FRESH_MS = 45_000;
const CHALLENGE_FRESH_MS = 3 * 60_000;
const ONLINE_FRESH_MS = 45_000;


export const Actions = {
  submitScore: defineAction({
    description:
      "Records one finished game's score (city, optional player name, match %, mode, date) for the leaderboard.",
    request: z.object({
      city: z.string().trim().min(1).max(60),
      name: z.string().trim().max(40).optional(),
      score: z.number().int().min(0).max(100),
      mode: z.enum(["daily", "free"]),
      dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      dabs: z.number().int().min(1).max(10),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [inserted] = await db
        .insert(schema.scores)
        .values({
          city: args.city,
          name: args.name && args.name.length > 0 ? args.name : null,
          score: args.score,
          mode: args.mode,
          dateKey: args.dateKey,
          dabs: args.dabs,
        })
        .returning();
      if (!inserted) throw new Error("submitScore: insert returned no rows");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  leaderboard: defineAction({
    description:
      "Returns today's top daily scores, either for one city or across all cities, best first.",
    request: z.object({
      dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      city: z.string().trim().max(60).optional(),
      limit: z.number().int().positive().max(50).default(20),
    }),
    response: z.object({
      rows: z.array(scoreRow),
      totalToday: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const where = args.city
        ? and(
            eq(schema.scores.dateKey, args.dateKey),
            eq(schema.scores.mode, "daily"),
            eq(schema.scores.city, args.city),
          )
        : and(eq(schema.scores.dateKey, args.dateKey), eq(schema.scores.mode, "daily"));
      const rows = await db
        .select()
        .from(schema.scores)
        .where(where)
        .orderBy(desc(schema.scores.score), asc(schema.scores.dabs), asc(schema.scores.id))
        .limit(args.limit);
      const all = await db
        .select({ id: schema.scores.id })
        .from(schema.scores)
        .where(and(eq(schema.scores.dateKey, args.dateKey), eq(schema.scores.mode, "daily")));
      return {
        rows: rows.map((r) => ({
          id: r.id,
          city: r.city,
          name: r.name,
          score: r.score,
          dabs: r.dabs,
          created_at: r.createdAt.toISOString(),
        })),
        totalToday: all.length,
      };
    },
  }),
  submitRareAnswers: defineAction({
    description:
      "Stores a player's rare-answer game answers (incrementing counts per prompt) and returns how many players gave each of the same answers.",
    request: z.object({
      answers: z
        .array(
          z.object({
            promptId: z.string().min(1).max(40),
            answerNorm: z.string().min(1).max(80),
            answerText: z.string().trim().min(1).max(80),
          }),
        )
        .min(1)
        .max(7),
    }),
    response: z.object({
      counts: z.array(z.object({ promptId: z.string(), count: z.number() })),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const counts: { promptId: string; count: number }[] = [];
      for (const a of args.answers) {
        const existing = await db
          .select()
          .from(schema.rareAnswers)
          .where(
            and(
              eq(schema.rareAnswers.promptId, a.promptId),
              eq(schema.rareAnswers.answerNorm, a.answerNorm),
            ),
          )
          .limit(1);
        const row = existing[0];
        if (row) {
          await db
            .update(schema.rareAnswers)
            .set({ count: row.count + 1, updatedAt: new Date() })
            .where(eq(schema.rareAnswers.id, row.id));
          counts.push({ promptId: a.promptId, count: row.count + 1 });
        } else {
          await db.insert(schema.rareAnswers).values({
            promptId: a.promptId,
            answerNorm: a.answerNorm,
            answerText: a.answerText,
            count: 1,
          });
          counts.push({ promptId: a.promptId, count: 1 });
        }
      }
      ctx.invalidateQueries();
      return { counts };
    },
  }),
  submitCityBattle: defineAction({
    description:
      "Adds a finished «أذكى مدينة» training battle's points and correct answers to the player's city (daily + all-time) and returns the city leaderboard.",
    request: z.object({
      city: z.string().trim().min(1).max(60),
      points: z.number().int().min(0).max(1000),
      won: z.boolean(),
      correct: z.number().int().min(0).max(5).default(0),
      token: z.string().min(8).max(80).optional(),
      dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
    response: z.object({ rows: z.array(cityRow) }),
    async handler(ctx, args) {
      await awardCity(ctx, {
        city: args.city,
        dateKey: args.dateKey ?? utcDateKey(),
        points: args.points,
        correct: args.correct,
        won: args.won,
        token: args.token,
      });
      ctx.invalidateQueries();
      return { rows: await cityBoard(ctx, args.dateKey ?? utcDateKey(), 20) };
    },
  }),

  cityLeaderboard: defineAction({
    description:
      "Returns the «أذكى مدينة» city leaderboard (points, correct answers, players, games, wins, win rate) for one day or all time, leader first.",
    request: z.object({
      scope: z.enum(["daily", "all"]).default("daily"),
      dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      limit: z.number().int().positive().max(50).default(20),
    }),
    response: z.object({ rows: z.array(cityRow) }),
    async handler(ctx, args) {
      const key = args.scope === "all" ? "all" : (args.dateKey ?? utcDateKey());
      return { rows: await cityBoard(ctx, key, args.limit) };
    },
  }),

  // ---- Real-player matchmaking for «أذكى مدينة» ----

  findMatch: defineAction({
    description:
      "Queues the player for a real «أذكى مدينة» opponent and pairs them immediately with any waiting player, whatever their city.",
    request: matchJoinRequest,
    response: matchStateResponse,
    async handler(ctx, args) {
      const now = Date.now();
      await cleanupMatches(ctx, now);
      const mine = await activeMatchFor(ctx, args.token, now);
      if (mine && mine.status === "playing") {
        await touchPlayer(ctx, mine, args.token, now);
        return await stateFor(ctx, (await loadMatch(ctx, mine.id)) ?? mine, args.token);
      }
      if (mine && mine.status === "waiting") {
        // The player already has a waiting room (an earlier search, a
        // challenge room, or a race that created two queue entries). Never
        // just hand it back: refresh it into the public queue, then merge
        // with any other waiting player so two searchers can never sit in
        // separate rooms invisible to each other. The client re-calls
        // findMatch while searching, so this also heals past races.
        const refreshed = await refreshWaiting(ctx, mine, args, "public", now);
        if (!refreshed) return await stateFor(ctx, mine, args.token);
        if (refreshed.status === "playing") return await stateFor(ctx, refreshed, args.token);
        await cancelOwnWaitingExcept(ctx, args.token, refreshed.id);
        const joined = await joinWaitingOpponent(ctx, args, now);
        if (joined) {
          await cancelWaiting(ctx, refreshed.id);
          return await stateFor(ctx, joined, args.token);
        }
        return await stateFor(ctx, (await loadMatch(ctx, refreshed.id)) ?? refreshed, args.token);
      }
      const joined = await joinWaitingOpponent(ctx, args, now);
      if (joined) return await stateFor(ctx, joined, args.token);
      const created = await createMatch(ctx, args, "public", now);
      return await stateFor(ctx, created, args.token);
    },
  }),

  createChallenge: defineAction({
    description:
      "Creates a private «أذكى مدينة» challenge room and returns its invite code for a friend to join.",
    request: matchJoinRequest,
    response: matchStateResponse,
    async handler(ctx, args) {
      const now = Date.now();
      await cleanupMatches(ctx, now);
      const mine = await activeMatchFor(ctx, args.token, now);
      if (mine && mine.status === "playing") return await stateFor(ctx, mine, args.token);
      if (mine && mine.status === "waiting") {
        // Switching intent: the existing waiting room becomes the private
        // challenge room (leaving the public queue), keeping its code.
        const refreshed = await refreshWaiting(ctx, mine, args, "challenge", now);
        if (refreshed) {
          await cancelOwnWaitingExcept(ctx, args.token, refreshed.id);
          return await stateFor(ctx, refreshed, args.token);
        }
        return await stateFor(ctx, mine, args.token);
      }
      const created = await createMatch(ctx, args, "challenge", now);
      return await stateFor(ctx, created, args.token);
    },
  }),

  joinChallenge: defineAction({
    description: "Joins a friend's «أذكى مدينة» challenge room by its invite code.",
    request: matchJoinRequest.extend({
      code: z.string().trim().min(4).max(12),
    }),
    response: matchStateResponse.extend({
      error: z.enum(["not_found", "full", "own"]).nullable(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = Date.now();
      await cleanupMatches(ctx, now);
      const rows = await db
        .select()
        .from(schema.matches)
        .where(eq(schema.matches.code, args.code.toUpperCase()))
        .limit(1);
      const match = rows[0];
      if (!match || match.status === "cancelled" || match.status === "done") {
        return { ...emptyState(now), error: "not_found" as const };
      }
      if (match.p1Token === args.token || match.p2Token === args.token) {
        return { ...(await stateFor(ctx, match, args.token)), error: "own" as const };
      }
      if (match.status !== "waiting" || match.p2Token) {
        return { ...emptyState(now), error: "full" as const };
      }
      const mine = await activeMatchFor(ctx, args.token, now);
      if (mine && mine.status === "playing") {
        return { ...emptyState(now), error: "full" as const };
      }
      const joined = await joinMatch(ctx, match.id, args, now);
      if (!joined) return { ...emptyState(now), error: "full" as const };
      // Leave no ghost queue entry behind for the joiner.
      if (mine && mine.status === "waiting") await cancelWaiting(ctx, mine.id);
      await cancelOwnWaitingExcept(ctx, args.token, joined.id);
      return { ...(await stateFor(ctx, joined, args.token)), error: null };
    },
  }),

  matchmakingStatus: defineAction({
    description:
      "Returns how many «أذكى مدينة» players are online and searching right now, for the lobby hint.",
    request: z.object({}),
    response: z.object({
      playersOnline: z.number(),
      searchingCount: z.number(),
      serverNow: z.number(),
    }),
    async handler(ctx) {
      const now = Date.now();
      await cleanupMatches(ctx, now);
      const presence = await presenceCounts(ctx, now);
      return { ...presence, serverNow: now };
    },
  }),

  matchState: defineAction({
    description:
      "Polls a live «أذكى مدينة» match: opponent city/name, both scores and answers, and synchronized round timing.",
    request: z.object({
      matchId: z.number().int().positive(),
      token: z.string().min(8).max(80),
    }),
    response: matchStateResponse,
    async handler(ctx, args) {
      const match = await loadMatch(ctx, args.matchId);
      if (!match) return emptyState(Date.now());
      // Only the two participants may read a match (ids are sequential).
      if (match.p1Token !== args.token && match.p2Token !== args.token) {
        return emptyState(Date.now());
      }
      const now = Date.now();
      await touchPlayer(ctx, match, args.token, now);
      const fresh = (await loadMatch(ctx, args.matchId)) ?? match;
      await maybeFinalize(ctx, fresh, now);
      const final = (await loadMatch(ctx, args.matchId)) ?? fresh;
      return await stateFor(ctx, final, args.token);
    },
  }),

  submitAnswer: defineAction({
    description:
      "Records the player's points for one question of a live «أذكى مدينة» match (idempotent per question).",
    request: z.object({
      matchId: z.number().int().positive(),
      token: z.string().min(8).max(80),
      qIndex: z.number().int().min(0).max(4),
      points: z.number().int().min(0).max(150),
    }),
    response: matchStateResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const match = await loadMatch(ctx, args.matchId);
      if (!match) return emptyState(Date.now());
      const now = Date.now();
      const isP1 = match.p1Token === args.token;
      const isP2 = match.p2Token === args.token;
      if (!isP1 && !isP2) return emptyState(Date.now());
      if ((isP1 || isP2) && match.status === "playing" && match.startedAt) {
        const roundStart = match.startedAt + args.qIndex * ROUND_MS;
        const answerEnd = roundStart + ANSWER_MS;
        // Accept during the answer window (+2s network grace); a late
        // timeout report (0 points) is accepted until the round ends.
        const inWindow = now >= roundStart - 1500 && now <= answerEnd + 2000;
        const lateZero = args.points === 0 && now <= roundStart + ROUND_MS + 2000;
        if (inWindow || lateZero) {
          const answers = parseAnswers(isP1 ? match.p1Answers : match.p2Answers);
          if (answers[args.qIndex] === null) {
            const remaining = Math.max(0, (answerEnd - now) / 1000);
            const cap = now > answerEnd ? 0 : 100 + Math.ceil(remaining) * 5 + 5;
            answers[args.qIndex] = Math.min(args.points, cap);
            const score = answers.reduce<number>((s, a) => s + (a ?? 0), 0);
            await db
              .update(schema.matches)
              .set(
                isP1
                  ? { p1Answers: JSON.stringify(answers), p1Score: score, p1LastSeen: now, updatedAt: new Date() }
                  : { p2Answers: JSON.stringify(answers), p2Score: score, p2LastSeen: now, updatedAt: new Date() },
              )
              .where(eq(schema.matches.id, match.id));
          }
        }
      }
      const fresh = (await loadMatch(ctx, args.matchId)) ?? match;
      await maybeFinalize(ctx, fresh, now);
      const final = (await loadMatch(ctx, args.matchId)) ?? fresh;
      ctx.invalidateQueries();
      return await stateFor(ctx, final, args.token);
    },
  }),

  cancelMatch: defineAction({
    description: "Cancels the player's waiting «أذكى مدينة» matchmaking/challenge room.",
    request: z.object({
      matchId: z.number().int().positive(),
      token: z.string().min(8).max(80),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const match = await loadMatch(ctx, args.matchId);
      if (match && match.status === "waiting" && match.p1Token === args.token) {
        await db
          .update(schema.matches)
          .set({ status: "cancelled", updatedAt: new Date() })
          .where(eq(schema.matches.id, match.id));
        ctx.invalidateQueries();
        return { ok: true };
      }
      return { ok: false };
    },
  }),

  generateQuestionSet: defineAction({
    description:
      "Generates a fresh AI question set for «أذكى مدينة» (shared daily set in daily mode, rotating-bank fallback) and attaches it to the match so both players get the same questions; without a matchId it returns a set for training play.",
    request: z.object({
      token: z.string().min(8).max(80),
      mode: z.enum(["daily", "free"]).default("free"),
      dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      seenIds: z.array(z.string().max(40)).max(250).optional(),
      matchId: z.number().int().positive().optional(),
    }),
    response: z.object({
      questions: z.array(questionRow),
      source: z.enum(["ai", "bank"]),
      state: matchStateResponse.nullable(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      if (args.matchId) {
        const match = await loadMatch(ctx, args.matchId);
        if (!match || (match.p1Token !== args.token && match.p2Token !== args.token)) {
          return { questions: [], source: "bank" as const, state: null };
        }
        if (match.questionsJson) {
          const state = await stateFor(ctx, match, args.token);
          return {
            questions: state.questions,
            source: match.questionsSource ?? "bank",
            state,
          };
        }
        const seen = [...parseSeen(match.p1SeenJson), ...(args.seenIds ?? [])];
        const set =
          match.mode === "daily"
            ? await dailyQuestionSet(ctx, match.dateKey || args.dateKey)
            : await freshQuestionSet(ctx, `match:${match.id}:${match.seed}`, seen);
        const now = Date.now();
        // Attach only before the round clock starts; after that both
        // clients are on the deterministic bank fallback and a swap would
        // split the match. Attaching during the countdown pulls the
        // start to now + 2.5s so both players sync on these questions.
        if (match.status === "waiting" || (match.status === "playing" && match.startedAt !== null && now < match.startedAt)) {
          await db
            .update(schema.matches)
            .set({
              questionsJson: JSON.stringify(set.questions),
              questionsSource: set.source,
              ...(match.status === "playing" ? { startedAt: now + 2_500 } : {}),
              updatedAt: new Date(),
            })
            .where(and(eq(schema.matches.id, match.id), isNull(schema.matches.questionsJson)));
          ctx.invalidateQueries();
        }
        const fresh = (await loadMatch(ctx, match.id)) ?? match;
        const state = await stateFor(ctx, fresh, args.token);
        return {
          questions: state.questions.length ? state.questions : set.questions,
          source: fresh.questionsSource ?? set.source,
          state,
        };
      }
      // Training play (no match): daily set, or a fresh set rate-limited
      // per player so the endpoint cannot be farmed for generations.
      if (args.mode === "daily") {
        const set = await dailyQuestionSet(ctx, args.dateKey);
        return { questions: set.questions, source: set.source, state: null };
      }
      const last = trainingGenAt.get(args.token) ?? 0;
      if (Date.now() - last < 15_000) {
        return {
          questions: pickBankQuestions(`training:${args.token}:${Date.now()}`, args.seenIds ?? []),
          source: "bank" as const,
          state: null,
        };
      }
      trainingGenAt.set(args.token, Date.now());
      const set = await freshQuestionSet(ctx, `training:${args.token}:${Date.now()}`, args.seenIds ?? []);
      return { questions: set.questions, source: set.source, state: null };
    },
  }),
} satisfies ActionsModule;

type MatchRow = typeof schema.matches.$inferSelect;
type JoinArgs = z.infer<typeof matchJoinRequest>;

function utcDateKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

// ---- AI question generation ----

const trainingGenAt = new Map<string, number>();

const CATEGORIES: Category[] = [
  "geography", "science", "history", "sports", "arts",
  "nature", "technology", "math", "food", "culture",
];

const aiSetSchema = z.object({
  questions: z
    .array(
      z.object({
        category: z.enum([
          "geography", "science", "history", "sports", "arts",
          "nature", "technology", "math", "food", "culture",
        ]),
        difficulty: z.enum(["easy", "medium", "hard"]),
        ar: z.string().min(5).max(220),
        en: z.string().min(5).max(220),
        optionsAr: z.array(z.string().min(1).max(80)).length(4),
        optionsEn: z.array(z.string().min(1).max(80)).length(4),
        correct: z.number().int().min(0).max(3),
      }),
    )
    .length(5),
});

function hashText(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function parseSeen(raw: string | null | undefined): string[] {
  try {
    const arr = JSON.parse(raw ?? "[]") as unknown;
    if (Array.isArray(arr)) return arr.filter((x): x is string => typeof x === "string");
  } catch {
    /* fall through */
  }
  return [];
}

function parseQuestions(raw: string | null | undefined): Question[] {
  try {
    const arr = JSON.parse(raw ?? "[]") as unknown;
    if (Array.isArray(arr)) {
      const parsed = z.array(questionRow).safeParse(arr);
      if (parsed.success && parsed.data.length === 5) return parsed.data as Question[];
    }
  } catch {
    /* fall through */
  }
  return [];
}

/** Semantic sanity checks beyond the schema shape. */
function validAiQuestions(qs: z.infer<typeof aiSetSchema>["questions"]): boolean {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  if (new Set(qs.map((q) => norm(q.ar))).size !== 5) return false;
  if (new Set(qs.map((q) => q.category)).size < 4) return false;
  for (const q of qs) {
    if (!/[\u0600-\u06FF]/.test(q.ar)) return false;
    if (!/[A-Za-z]/.test(q.en)) return false;
    if (new Set(q.optionsAr.map(norm)).size !== 4) return false;
    if (new Set(q.optionsEn.map(norm)).size !== 4) return false;
    if (q.optionsAr.some((o) => !/[\u0600-\u06FF0-9]/.test(o))) return false;
  }
  return true;
}

/**
 * One fresh AI set, or null when generation is unavailable/invalid.
 * Categories rotate per set, difficulty is 2 easy + 2 medium + 1 hard,
 * and recent questions are listed as do-not-repeat.
 */
async function aiGenerate(
  ctx: Ctx,
  seed: string,
  avoidTexts: string[],
): Promise<Question[] | null> {
  const rand = (() => {
    let a = parseInt(hashText(seed), 36) || 1;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  })();
  const cats = [...CATEGORIES];
  for (let i = cats.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = cats[i] as Category;
    cats[i] = cats[j] as Category;
    cats[j] = tmp;
  }
  const slots = cats.slice(0, 5).map((category, i) => ({
    category,
    difficulty: (["easy", "easy", "medium", "medium", "hard"] as const)[i] as string,
  }));
  // Shuffle slot order so difficulty does not always ramp the same way.
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = slots[i] as (typeof slots)[number];
    slots[i] = slots[j] as (typeof slots)[number];
    slots[j] = tmp;
  }
  const avoid = avoidTexts.slice(0, 40);
  const prompt = [
    "Generate exactly 5 multiple-choice general-knowledge trivia questions for a fast city-vs-city quiz game played by Arabic and English speakers of all ages.",
    "Slots (in order): " +
      slots.map((s, i) => `${i + 1}. category=${s.category}, difficulty=${s.difficulty}`).join("; ") +
      ".",
    "Each question must appear in Modern Standard Arabic (ar) and English (en) with the same meaning, 4 short options in each language in the same order, and `correct` = index of the one correct option. Vary the correct position across questions.",
    "Rules: only timeless, well-established, unambiguous facts with exactly one defensible answer; plausible but clearly wrong distractors; no politics, no religion, no current events, no opinions, no trick questions; keep numbers identical in both languages using Western digits; options must not repeat within a question.",
    avoid.length
      ? "Do NOT repeat or rephrase any of these recent questions:\n- " + avoid.join("\n- ")
      : "",
  ]
    .filter(Boolean)
    .join("\n");
  // One retry when the model returns a malformed/invalid set; timeouts
  // and service errors fall back to the bank immediately.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const out = await ctx.inference.complete(prompt, {
        schema: aiSetSchema,
        system: "You are a careful trivia writer for a bilingual Arabic/English quiz game.",
        timeout_secs: 20,
      });
      if (!validAiQuestions(out.questions)) continue;
      return out.questions.map((q) =>
        shuffleOptions(
          { ...q, id: `ai-${hashText(q.ar)}` },
          `ai-opts:${seed}:${q.ar}`,
        ),
      );
    } catch (e) {
      if (!InferenceSchemaError.is(e)) return null;
    }
  }
  return null;
}

async function recentAvoidTexts(ctx: Ctx): Promise<string[]> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.questionSets)
    .orderBy(desc(schema.questionSets.id))
    .limit(12);
  const texts: string[] = [];
  for (const row of rows) {
    for (const q of parseQuestions(row.questionsJson)) texts.push(q.ar);
  }
  return texts;
}

async function storeQuestionSet(
  ctx: Ctx,
  dateKey: string | null,
  source: "ai" | "bank",
  questions: Question[],
): Promise<void> {
  const db = ctx.db<typeof schema>();
  const [inserted] = await db
    .insert(schema.questionSets)
    .values({ dateKey, source, questionsJson: JSON.stringify(questions) })
    .returning();
  if (inserted) {
    // Keep the table bounded; only recent sets matter for avoid-lists,
    // but never prune a daily set younger than a week of ids.
    await db
      .delete(schema.questionSets)
      .where(and(lt(schema.questionSets.id, inserted.id - 300), isNull(schema.questionSets.dateKey)));
  }
}

/** Fresh per-match set: AI first, rotating bank (seen-avoiding) fallback. */
async function freshQuestionSet(
  ctx: Ctx,
  seed: string,
  seenIds: string[],
): Promise<{ questions: Question[]; source: "ai" | "bank" }> {
  const ai = await aiGenerate(ctx, seed, await recentAvoidTexts(ctx));
  if (ai) {
    await storeQuestionSet(ctx, null, "ai", ai);
    return { questions: ai, source: "ai" };
  }
  const bank = pickBankQuestions(seed, seenIds);
  await storeQuestionSet(ctx, null, "bank", bank);
  return { questions: bank, source: "bank" };
}

/** The shared daily set: generated once per day, reused by all daily play. */
async function dailyQuestionSet(
  ctx: Ctx,
  dateKey: string,
): Promise<{ questions: Question[]; source: "ai" | "bank" }> {
  const db = ctx.db<typeof schema>();
  const load = async () => {
    const rows = await db
      .select()
      .from(schema.questionSets)
      .where(eq(schema.questionSets.dateKey, dateKey))
      .orderBy(desc(schema.questionSets.id))
      .limit(1);
    return rows[0] ?? null;
  };
  const existing = await load();
  if (existing) {
    const questions = parseQuestions(existing.questionsJson);
    if (questions.length === 5) return { questions, source: existing.source };
  }
  const ai = await aiGenerate(ctx, `daily:${dateKey}`, await recentAvoidTexts(ctx));
  const set = ai
    ? { questions: ai, source: "ai" as const }
    : { questions: pickBankQuestions(`daily:${dateKey}`, []), source: "bank" as const };
  // A parallel first-player may have stored today's set while we generated.
  const raced = await load();
  if (raced) {
    const questions = parseQuestions(raced.questionsJson);
    if (questions.length === 5) return { questions, source: raced.source };
  }
  await storeQuestionSet(ctx, dateKey, set.source, set.questions);
  return set;
}

function parseAnswers(raw: string): (number | null)[] {
  try {
    const arr = JSON.parse(raw) as unknown;
    if (Array.isArray(arr)) {
      return Array.from({ length: 5 }, (_, i) =>
        typeof arr[i] === "number" ? (arr[i] as number) : null,
      );
    }
  } catch {
    /* fall through */
  }
  return [null, null, null, null, null];
}

function emptyState(now: number): z.infer<typeof matchStateResponse> {
  return {
    matchId: null,
    code: null,
    status: "none",
    kind: null,
    mode: null,
    seed: null,
    startedAt: null,
    serverNow: now,
    opponentCity: null,
    opponentName: null,
    opponentScore: 0,
    opponentAnswers: [null, null, null, null, null],
    opponentLastSeen: 0,
    myScore: 0,
    myAnswers: [null, null, null, null, null],
    awarded: false,
    questions: [],
    questionsSource: null,
    playersOnline: 0,
    searchingCount: 0,
    queuePosition: 0,
  };
}

function isFreshWaiting(match: MatchRow, now: number): boolean {
  if (match.status !== "waiting") return false;
  const freshMs = match.kind === "public" ? PUBLIC_FRESH_MS : CHALLENGE_FRESH_MS;
  return now - match.p1LastSeen <= freshMs;
}

/** Live presence: distinct recently-seen players + fresh public searchers. */
async function presenceCounts(
  ctx: Ctx,
  now: number,
  forMatch?: MatchRow,
): Promise<{ playersOnline: number; searchingCount: number; queuePosition: number }> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.matches)
    .where(or(eq(schema.matches.status, "waiting"), eq(schema.matches.status, "playing")))
    .orderBy(asc(schema.matches.id));
  const online = new Set<string>();
  let searchingCount = 0;
  let queuePosition = 0;
  for (const row of rows) {
    if (row.status === "waiting" && isFreshWaiting(row, now)) {
      online.add(row.p1Token);
      if (row.kind === "public") {
        searchingCount += 1;
        if (forMatch && row.id <= forMatch.id) queuePosition += 1;
      }
    }
    if (row.status === "playing") {
      if (now - row.p1LastSeen <= ONLINE_FRESH_MS) online.add(row.p1Token);
      if (row.p2Token && now - row.p2LastSeen <= ONLINE_FRESH_MS) online.add(row.p2Token);
    }
  }
  if (!forMatch || forMatch.status !== "waiting" || forMatch.kind !== "public") {
    queuePosition = 0;
  }
  return { playersOnline: online.size, searchingCount, queuePosition };
}

async function stateFor(
  ctx: Ctx,
  match: MatchRow,
  token: string,
): Promise<z.infer<typeof matchStateResponse>> {
  const isP1 = match.p1Token === token;
  const presence = await presenceCounts(ctx, Date.now(), match);
  return {
    matchId: match.id,
    // Invite code only for the room creator, never the opponent/guests.
    code: isP1 ? match.code : null,
    status: match.status,
    kind: match.kind,
    mode: match.mode,
    seed: match.seed,
    startedAt: match.startedAt,
    serverNow: Date.now(),
    opponentCity: isP1 ? match.p2City : match.p1City,
    opponentName: isP1 ? match.p2Name : match.p1Name,
    opponentScore: isP1 ? match.p2Score : match.p1Score,
    opponentAnswers: parseAnswers(isP1 ? match.p2Answers : match.p1Answers),
    opponentLastSeen: isP1 ? match.p2LastSeen : match.p1LastSeen,
    myScore: isP1 ? match.p1Score : match.p2Score,
    myAnswers: parseAnswers(isP1 ? match.p1Answers : match.p2Answers),
    awarded: match.awarded === 1,
    questions: parseQuestions(match.questionsJson),
    questionsSource: match.questionsSource,
    ...presence,
  };
}

async function loadMatch(ctx: Ctx, id: number): Promise<MatchRow | null> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.matches).where(eq(schema.matches.id, id)).limit(1);
  return rows[0] ?? null;
}

/**
 * Expire waiting rooms whose owner stopped polling (closed tab, lost
 * net), and settle matches both players abandoned after playing so the
 * city points they earned still reach the leaderboard.
 */
async function cleanupMatches(ctx: Ctx, now: number): Promise<void> {
  const db = ctx.db<typeof schema>();
  const waiting = await db
    .select()
    .from(schema.matches)
    .where(eq(schema.matches.status, "waiting"));
  for (const row of waiting) {
    if (!isFreshWaiting(row, now)) await cancelWaiting(ctx, row.id);
  }
  const playing = await db
    .select()
    .from(schema.matches)
    .where(eq(schema.matches.status, "playing"));
  for (const row of playing) {
    if (!row.startedAt || now <= row.startedAt + TOTAL_MS + 10 * 60_000) continue;
    const played =
      parseAnswers(row.p1Answers).some((a) => a !== null) ||
      parseAnswers(row.p2Answers).some((a) => a !== null);
    if (played) {
      await maybeFinalize(ctx, row, now);
    } else {
      await db
        .update(schema.matches)
        .set({ status: "cancelled", updatedAt: new Date() })
        .where(and(eq(schema.matches.id, row.id), eq(schema.matches.status, "playing")));
    }
  }
}

async function cancelWaiting(ctx: Ctx, matchId: number): Promise<void> {
  const db = ctx.db<typeof schema>();
  await db
    .update(schema.matches)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(and(eq(schema.matches.id, matchId), eq(schema.matches.status, "waiting")));
  ctx.invalidateQueries();
}

/** Drop duplicate waiting rooms for one player (past races / stale intents). */
async function cancelOwnWaitingExcept(
  ctx: Ctx,
  token: string,
  exceptId: number,
): Promise<void> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.matches)
    .where(
      and(eq(schema.matches.status, "waiting"), eq(schema.matches.p1Token, token)),
    );
  for (const row of rows) {
    if (row.id !== exceptId) await cancelWaiting(ctx, row.id);
  }
}

async function activeMatchFor(ctx: Ctx, token: string, now: number): Promise<MatchRow | null> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.matches)
    .where(
      and(
        or(eq(schema.matches.p1Token, token), eq(schema.matches.p2Token, token)),
        or(eq(schema.matches.status, "waiting"), eq(schema.matches.status, "playing")),
      ),
    )
    .orderBy(desc(schema.matches.id));
  // Prefer a live match, then the newest fresh waiting room.
  const playing = rows.find((r) => r.status === "playing");
  const match = playing ?? rows.find((r) => isFreshWaiting(r, now)) ?? rows[0];
  if (!match) return null;
  if (match.status === "waiting" && !isFreshWaiting(match, now)) {
    await cancelWaiting(ctx, match.id);
    return null;
  }
  if (match.status === "playing" && match.startedAt && now > match.startedAt + TOTAL_MS + 30_000) {
    await maybeFinalize(ctx, match, now);
    return null;
  }
  return match;
}

/**
 * Re-purpose the player's waiting room for the newly chosen intent
 * (public queue <-> private challenge), refreshing city/name/mode/seed and
 * the freshness heartbeat. Returns the freshest row (may now be playing if
 * an opponent joined in the meantime).
 */
async function refreshWaiting(
  ctx: Ctx,
  match: MatchRow,
  args: JoinArgs,
  kind: "public" | "challenge",
  now: number,
): Promise<MatchRow | null> {
  const db = ctx.db<typeof schema>();
  const seed =
    args.mode === "daily"
      ? `smart:${args.dateKey}`
      : match.mode === "free"
        ? match.seed
        : `smart-free:${now}:${Math.random()}`;
  const intentChanged = match.mode !== args.mode || match.dateKey !== args.dateKey;
  const [updated] = await db
    .update(schema.matches)
    .set({
      kind,
      mode: args.mode,
      seed,
      dateKey: args.dateKey,
      // A mode/day switch invalidates the attached set (daily set differs
      // from a free set); the client re-triggers generation.
      ...(intentChanged ? { questionsJson: null, questionsSource: null } : {}),
      p1SeenJson: JSON.stringify(args.seenIds ?? parseSeen(match.p1SeenJson)),
      p1StatsToken: args.statsToken ?? match.p1StatsToken,
      p1City: args.city,
      p1Name: args.name && args.name.length > 0 ? args.name : null,
      p1LastSeen: now,
      updatedAt: new Date(),
    })
    .where(and(eq(schema.matches.id, match.id), eq(schema.matches.status, "waiting")))
    .returning();
  if (updated) {
    ctx.invalidateQueries();
    return updated;
  }
  return loadMatch(ctx, match.id);
}

/**
 * Join the oldest fresh public waiter, whatever their city. Retries past
 * entries another player grabbed first. Null when nobody is waiting.
 */
async function joinWaitingOpponent(
  ctx: Ctx,
  args: JoinArgs,
  now: number,
): Promise<MatchRow | null> {
  const db = ctx.db<typeof schema>();
  for (let attempt = 0; attempt < 6; attempt++) {
    const waiting = await db
      .select()
      .from(schema.matches)
      .where(
        and(
          eq(schema.matches.status, "waiting"),
          eq(schema.matches.kind, "public"),
          ne(schema.matches.p1Token, args.token),
        ),
      )
      .orderBy(asc(schema.matches.id))
      .limit(12);
    const pick = waiting.find((w) => isFreshWaiting(w, now));
    if (!pick) return null;
    const joined = await joinMatch(ctx, pick.id, args, now);
    if (joined) return joined;
  }
  return null;
}

function makeCode(): string {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

async function createMatch(
  ctx: Ctx,
  args: JoinArgs,
  kind: "public" | "challenge",
  now: number,
): Promise<MatchRow> {
  const db = ctx.db<typeof schema>();
  const seed = args.mode === "daily" ? `smart:${args.dateKey}` : `smart-free:${now}:${Math.random()}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const [inserted] = await db
        .insert(schema.matches)
        .values({
          code: makeCode(),
          status: "waiting",
          kind,
          mode: args.mode,
          seed,
          dateKey: args.dateKey,
          p1Token: args.token,
          p1StatsToken: args.statsToken ?? null,
          p1SeenJson: JSON.stringify(args.seenIds ?? []),
          p1City: args.city,
          p1Name: args.name && args.name.length > 0 ? args.name : null,
          p1LastSeen: now,
        })
        .returning();
      if (inserted) {
        ctx.invalidateQueries();
        return inserted;
      }
    } catch {
      /* code collision: retry */
    }
  }
  throw new Error("createMatch: could not create match");
}

async function joinMatch(
  ctx: Ctx,
  matchId: number,
  args: JoinArgs,
  now: number,
): Promise<MatchRow | null> {
  const db = ctx.db<typeof schema>();
  const current = await loadMatch(ctx, matchId);
  if (!current || current.status !== "waiting" || current.p2Token) return null;
  // Bank fallback set picked for the creator may repeat questions the
  // joiner has seen: re-pick avoiding both players' seen lists (free mode
  // only — the daily set is shared by everyone that day). AI sets are
  // fresh, so they never need this.
  let questionsJson = current.questionsJson;
  if (current.mode === "free" && current.questionsSource === "bank" && questionsJson) {
    const joinerSeen = new Set(args.seenIds ?? []);
    const attached = parseQuestions(questionsJson);
    if (attached.some((q) => joinerSeen.has(q.id))) {
      const seen = [...parseSeen(current.p1SeenJson), ...(args.seenIds ?? [])];
      questionsJson = JSON.stringify(
        pickBankQuestions(`match:${current.id}:${current.seed}:join`, seen),
      );
    }
  }
  const [joined] = await db
    .update(schema.matches)
    .set({
      p2Token: args.token,
      p2StatsToken: args.statsToken ?? null,
      p2City: args.city,
      p2Name: args.name && args.name.length > 0 ? args.name : null,
      p2LastSeen: now,
      status: "playing",
      questionsJson,
      // No set attached yet: stretch the VS countdown while the AI set
      // generates; attaching pulls the start back (see generateQuestionSet).
      startedAt: now + (questionsJson ? COUNTDOWN_MS : QUESTIONS_WAIT_MS),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.matches.id, matchId),
        eq(schema.matches.status, "waiting"),
        isNull(schema.matches.p2Token),
      ),
    )
    .returning();
  if (joined) ctx.invalidateQueries();
  return joined ?? null;
}

async function touchPlayer(ctx: Ctx, match: MatchRow, token: string, now: number): Promise<void> {
  const db = ctx.db<typeof schema>();
  if (match.p1Token === token) {
    await db.update(schema.matches).set({ p1LastSeen: now }).where(eq(schema.matches.id, match.id));
  } else if (match.p2Token === token) {
    await db.update(schema.matches).set({ p2LastSeen: now }).where(eq(schema.matches.id, match.id));
  }
}

/** When both players answered everything, or time ran out, award city stats once. */
async function maybeFinalize(ctx: Ctx, match: MatchRow, now: number): Promise<void> {
  if (match.status !== "playing" || match.awarded === 1 || !match.p2Token || !match.p2City) return;
  const a1 = parseAnswers(match.p1Answers);
  const a2 = parseAnswers(match.p2Answers);
  const bothDone = a1.every((a) => a !== null) && a2.every((a) => a !== null);
  const timeUp = match.startedAt !== null && now > match.startedAt + TOTAL_MS + 5_000;
  if (!bothDone && !timeUp) return;
  const db = ctx.db<typeof schema>();
  const [claimed] = await db
    .update(schema.matches)
    .set({ status: "done", awarded: 1, updatedAt: new Date() })
    .where(and(eq(schema.matches.id, match.id), eq(schema.matches.awarded, 0)))
    .returning();
  if (!claimed) return;
  const correct1 = a1.filter((a) => (a ?? 0) > 0).length;
  const correct2 = a2.filter((a) => (a ?? 0) > 0).length;
  await awardCity(ctx, {
    city: match.p1City,
    dateKey: match.dateKey || utcDateKey(),
    points: match.p1Score,
    correct: correct1,
    won: match.p1Score > match.p2Score,
    token: match.p1StatsToken ?? match.p1Token,
  });
  await awardCity(ctx, {
    city: match.p2City,
    dateKey: match.dateKey || utcDateKey(),
    points: match.p2Score,
    correct: correct2,
    won: match.p2Score > match.p1Score,
    token: match.p2StatsToken ?? match.p2Token,
  });
  ctx.invalidateQueries();
}

async function awardCity(
  ctx: Ctx,
  args: { city: string; dateKey: string; points: number; correct: number; won: boolean; token?: string },
): Promise<void> {
  const db = ctx.db<typeof schema>();
  for (const key of [args.dateKey, "all"]) {
    const rows = await db
      .select()
      .from(schema.cityStats)
      .where(and(eq(schema.cityStats.city, args.city), eq(schema.cityStats.dateKey, key)))
      .limit(1);
    const row = rows[0];
    if (row) {
      await db
        .update(schema.cityStats)
        .set({
          points: row.points + args.points,
          correct: row.correct + args.correct,
          games: row.games + 1,
          wins: row.wins + (args.won ? 1 : 0),
          updatedAt: new Date(),
        })
        .where(and(eq(schema.cityStats.city, args.city), eq(schema.cityStats.dateKey, key)));
    } else {
      await db.insert(schema.cityStats).values({
        city: args.city,
        dateKey: key,
        points: args.points,
        correct: args.correct,
        games: 1,
        wins: args.won ? 1 : 0,
      });
    }
    if (args.token) {
      const seen = await db
        .select()
        .from(schema.cityPlayers)
        .where(
          and(
            eq(schema.cityPlayers.city, args.city),
            eq(schema.cityPlayers.dateKey, key),
            eq(schema.cityPlayers.token, args.token),
          ),
        )
        .limit(1);
      if (!seen[0]) {
        await db.insert(schema.cityPlayers).values({ city: args.city, dateKey: key, token: args.token });
      }
    }
  }
  // Keep the legacy aggregate in sync.
  const legacy = await db
    .select()
    .from(schema.cityPoints)
    .where(eq(schema.cityPoints.city, args.city))
    .limit(1);
  const lrow = legacy[0];
  if (lrow) {
    await db
      .update(schema.cityPoints)
      .set({
        points: lrow.points + args.points,
        games: lrow.games + 1,
        wins: lrow.wins + (args.won ? 1 : 0),
        updatedAt: new Date(),
      })
      .where(eq(schema.cityPoints.city, args.city));
  } else {
    await db.insert(schema.cityPoints).values({
      city: args.city,
      points: args.points,
      games: 1,
      wins: args.won ? 1 : 0,
    });
  }
}

async function cityBoard(
  ctx: Ctx,
  dateKey: string,
  limit: number,
): Promise<z.infer<typeof cityRow>[]> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.cityStats)
    .where(eq(schema.cityStats.dateKey, dateKey))
    .orderBy(desc(schema.cityStats.points), desc(schema.cityStats.correct), desc(schema.cityStats.wins))
    .limit(limit);
  const players = await db
    .select()
    .from(schema.cityPlayers)
    .where(eq(schema.cityPlayers.dateKey, dateKey));
  const counts = new Map<string, number>();
  for (const p of players) counts.set(p.city, (counts.get(p.city) ?? 0) + 1);
  return rows.map((r) => ({
    city: r.city,
    points: r.points,
    correct: r.correct,
    players: counts.get(r.city) ?? 0,
    games: r.games,
    wins: r.wins,
    winRate: r.games > 0 ? Math.round((r.wins / r.games) * 100) : 0,
  }));
}

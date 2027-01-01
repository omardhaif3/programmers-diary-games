// «مدينتك أذكى؟» — Cloudflare Worker backend (free tier)
//
// خادم المباريات الحقيقية ولوحات الصدارة لموقع GitHub Pages الثابت.
// Implements the same action protocol the web client uses:
//   POST /actions  { "action": "findMatch", "args": { ... } }  ->  { "data": ... }
//   GET  /health   ->  { "ok": true, ... }
//
// Storage: ONE Durable Object ("main") holds all state in its persistent
// storage. A single DO instance serializes every request, which makes the
// matchmaking queue atomic (two players can never grab the same opponent)
// and keeps leaderboards consistent — no KV eventual-consistency races.
// SQLite-backed Durable Objects are included in the Workers Free plan.
//
// CORS: browser calls are accepted from ALLOWED_ORIGINS (comma-separated
// env var, defaults to the GitHub Pages origin below).

const ANSWER_MS = 10_000;
const ROUND_MS = 13_500;
const TOTAL_MS = ROUND_MS * 5;
const COUNTDOWN_MS = 3_500;
// A waiting room is matchable only while its owner keeps polling
// (lastSeen freshness): closed tabs expire, active searchers never do.
const PUBLIC_FRESH_MS = 45_000;
const CHALLENGE_FRESH_MS = 3 * 60_000;
const ONLINE_FRESH_MS = 45_000;
const DEFAULT_ORIGINS = "https://omardhaif3.github.io";

// ---------- validation (mirrors server/src/actions.ts zod schemas) ----------
const isStr = (v, min, max) => typeof v === "string" && v.trim().length >= min && v.trim().length <= max;
const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validJoin(a) {
  return (
    a &&
    isStr(a.token, 8, 80) &&
    (a.statsToken === undefined || isStr(a.statsToken, 8, 80)) &&
    isStr(a.city, 1, 60) &&
    (a.name === undefined || isStr(a.name, 0, 24)) &&
    (a.mode === undefined || a.mode === "daily" || a.mode === "free") &&
    typeof a.dateKey === "string" &&
    DATE_RE.test(a.dateKey)
  );
}

const VALIDATORS = {
  findMatch: validJoin,
  createChallenge: validJoin,
  joinChallenge: (a) => validJoin(a) && isStr(a.code, 4, 12),
  matchState: (a) => a && isInt(a.matchId, 1, Number.MAX_SAFE_INTEGER) && isStr(a.token, 8, 80),
  submitAnswer: (a) =>
    a &&
    isInt(a.matchId, 1, Number.MAX_SAFE_INTEGER) &&
    isStr(a.token, 8, 80) &&
    isInt(a.qIndex, 0, 4) &&
    isInt(a.points, 0, 150),
  cancelMatch: (a) => a && isInt(a.matchId, 1, Number.MAX_SAFE_INTEGER) && isStr(a.token, 8, 80),
  matchmakingStatus: (a) => !a || typeof a === "object",
  submitCityBattle: (a) =>
    a &&
    isStr(a.city, 1, 60) &&
    isInt(a.points, 0, 1000) &&
    typeof a.won === "boolean" &&
    (a.correct === undefined || isInt(a.correct, 0, 5)) &&
    (a.token === undefined || isStr(a.token, 8, 80)) &&
    (a.dateKey === undefined || DATE_RE.test(a.dateKey)),
  cityLeaderboard: (a) =>
    !a ||
    ((a.scope === undefined || a.scope === "daily" || a.scope === "all") &&
      (a.dateKey === undefined || DATE_RE.test(a.dateKey)) &&
      (a.limit === undefined || isInt(a.limit, 1, 50))),
  submitScore: (a) =>
    a &&
    isStr(a.city, 1, 60) &&
    (a.name === undefined || isStr(a.name, 0, 40)) &&
    isInt(a.score, 0, 100) &&
    (a.mode === "daily" || a.mode === "free") &&
    DATE_RE.test(a.dateKey || "") &&
    isInt(a.dabs, 1, 10),
  leaderboard: (a) =>
    a &&
    DATE_RE.test(a.dateKey || "") &&
    (a.city === undefined || isStr(a.city, 0, 60)) &&
    (a.limit === undefined || isInt(a.limit, 1, 50)),
  submitRareAnswers: (a) =>
    a &&
    Array.isArray(a.answers) &&
    a.answers.length >= 1 &&
    a.answers.length <= 7 &&
    a.answers.every(
      (x) => x && isStr(x.promptId, 1, 40) && isStr(x.answerNorm, 1, 80) && isStr(x.answerText, 1, 80),
    ),
};

// ---------- state ----------
function freshState() {
  return {
    seq: 0,
    scoreSeq: 0,
    matches: {}, // id -> match
    codes: {}, // invite code -> match id
    queue: [], // waiting public match ids, oldest first
    players: {}, // player token -> active match id
    stats: {}, // dateKey|'all' -> city -> {points, correct, games, wins}
    cityPlayers: {}, // `${dateKey}|${city}` -> [tokens]
    scores: {}, // dateKey -> [color-game rows]
    rare: {}, // `${promptId}|${answerNorm}` -> count
  };
}

const now = () => Date.now();
const emptyAnswers = () => [null, null, null, null, null];
const utcDateKey = () => new Date().toISOString().slice(0, 10);

function makeCode() {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

/** Bound stored state: drop finished matches and old daily buckets. */
function prune(s) {
  const cutoff = now() - 2 * 60 * 60_000;
  for (const [id, m] of Object.entries(s.matches)) {
    const staleWaiting = m.status === "waiting" && !isFreshWaiting(m);
    const staleDone = (m.status === "done" || m.status === "cancelled") && m.createdAt < cutoff;
    if (staleWaiting || staleDone) {
      if (staleWaiting) m.status = "cancelled";
      if (staleDone) {
        delete s.matches[id];
        delete s.codes[m.code];
      }
    }
  }
  s.queue = s.queue.filter((id) => s.matches[id] && s.matches[id].status === "waiting");
  const dayMs = 24 * 60 * 60_000;
  const scoreCutoff = new Date(now() - 7 * dayMs).toISOString().slice(0, 10);
  for (const key of Object.keys(s.scores)) if (key < scoreCutoff) delete s.scores[key];
  const statsCutoff = new Date(now() - 31 * dayMs).toISOString().slice(0, 10);
  for (const key of Object.keys(s.stats)) {
    if (key !== "all" && key < statsCutoff) delete s.stats[key];
  }
  for (const key of Object.keys(s.cityPlayers)) {
    const dateKey = key.split("|")[0];
    if (dateKey !== "all" && dateKey < statsCutoff) delete s.cityPlayers[key];
  }
}

// ---------- game logic (same semantics as server/src/actions.ts) ----------
function isFreshWaiting(m) {
  if (!m || m.status !== "waiting") return false;
  const freshMs = m.kind === "public" ? PUBLIC_FRESH_MS : CHALLENGE_FRESH_MS;
  return now() - m.p1.lastSeen <= freshMs;
}

function presenceCounts(s, forMatch) {
  const at = now();
  const online = new Set();
  let searchingCount = 0;
  let queuePosition = 0;
  const matches = Object.values(s.matches).sort((a, b) => a.id - b.id);
  for (const m of matches) {
    if (m.status === "waiting" && isFreshWaiting(m)) {
      online.add(m.p1.token);
      if (m.kind === "public") {
        searchingCount += 1;
        if (forMatch && m.id <= forMatch.id) queuePosition += 1;
      }
    }
    if (m.status === "playing") {
      if (at - m.p1.lastSeen <= ONLINE_FRESH_MS) online.add(m.p1.token);
      if (m.p2 && at - m.p2.lastSeen <= ONLINE_FRESH_MS) online.add(m.p2.token);
    }
  }
  if (!forMatch || forMatch.status !== "waiting" || forMatch.kind !== "public") queuePosition = 0;
  return { playersOnline: online.size, searchingCount, queuePosition };
}

function stateFor(s, m, token) {
  const isP1 = m.p1.token === token;
  const me = isP1 ? m.p1 : m.p2 || { answers: emptyAnswers(), score: 0 };
  const opp = isP1 ? m.p2 : m.p1;
  return {
    matchId: m.id,
    // Invite code only for the room creator, never the opponent/guests.
    code: isP1 ? m.code : null,
    status: m.status,
    kind: m.kind,
    mode: m.mode,
    seed: m.seed,
    startedAt: m.startedAt,
    serverNow: now(),
    opponentCity: opp ? opp.city : null,
    opponentName: opp ? opp.name : null,
    opponentScore: opp ? opp.score : 0,
    opponentAnswers: opp ? opp.answers : emptyAnswers(),
    opponentLastSeen: opp ? opp.lastSeen : 0,
    myScore: me.score,
    myAnswers: me.answers,
    awarded: Boolean(m.awarded),
    ...presenceCounts(s, m),
  };
}

const emptyState = () => ({
  matchId: null, code: null, status: "none", kind: null, mode: null, seed: null,
  startedAt: null, serverNow: now(), opponentCity: null, opponentName: null,
  opponentScore: 0, opponentAnswers: emptyAnswers(), opponentLastSeen: 0,
  myScore: 0, myAnswers: emptyAnswers(), awarded: false,
  playersOnline: 0, searchingCount: 0, queuePosition: 0,
});

function awardCity(s, { city, dateKey, points, correct, won, token }) {
  for (const key of [dateKey, "all"]) {
    const bucket = s.stats[key] || (s.stats[key] = {});
    const row = bucket[city] || (bucket[city] = { points: 0, correct: 0, games: 0, wins: 0 });
    row.points += points;
    row.correct += correct;
    row.games += 1;
    row.wins += won ? 1 : 0;
    if (token) {
      const list = s.cityPlayers[`${key}|${city}`] || (s.cityPlayers[`${key}|${city}`] = []);
      if (!list.includes(token)) list.push(token);
    }
  }
}

function cityBoard(s, dateKey, limit) {
  const bucket = s.stats[dateKey] || {};
  const rows = Object.entries(bucket).map(([city, r]) => ({
    city,
    points: r.points,
    correct: r.correct,
    players: (s.cityPlayers[`${dateKey}|${city}`] || []).length,
    games: r.games,
    wins: r.wins,
    winRate: r.games > 0 ? Math.round((r.wins / r.games) * 100) : 0,
  }));
  rows.sort((a, b) => b.points - a.points || b.correct - a.correct || b.wins - a.wins);
  return rows.slice(0, limit);
}

function maybeFinalize(s, m) {
  if (m.status !== "playing" || m.awarded || !m.p2) return m;
  const bothDone =
    m.p1.answers.every((a) => a !== null) && m.p2.answers.every((a) => a !== null);
  const timeUp = m.startedAt && now() > m.startedAt + TOTAL_MS + 5_000;
  if (!bothDone && !timeUp) return m;
  m.status = "done";
  m.awarded = true;
  const correct = (p) => p.answers.filter((a) => (a ?? 0) > 0).length;
  awardCity(s, {
    city: m.p1.city, dateKey: m.dateKey, points: m.p1.score,
    correct: correct(m.p1), won: m.p1.score > m.p2.score, token: m.p1.statsToken || m.p1.token,
  });
  awardCity(s, {
    city: m.p2.city, dateKey: m.dateKey, points: m.p2.score,
    correct: correct(m.p2), won: m.p2.score > m.p1.score, token: m.p2.statsToken || m.p2.token,
  });
  return m;
}

function createMatch(s, args, kind) {
  const id = ++s.seq;
  let code = makeCode();
  while (s.codes[code]) code = makeCode();
  const m = {
    id,
    code,
    status: "waiting",
    kind,
    mode: args.mode || "free",
    seed: args.mode === "daily" ? `smart:${args.dateKey}` : `smart-free:${now()}:${Math.random()}`,
    dateKey: args.dateKey,
    createdAt: now(),
    startedAt: null,
    awarded: false,
    p1: {
      token: args.token, statsToken: args.statsToken || null,
      city: args.city.trim(), name: args.name?.trim() || null,
      answers: emptyAnswers(), score: 0, lastSeen: now(),
    },
    p2: null,
  };
  s.matches[id] = m;
  s.codes[code] = id;
  if (kind === "public") s.queue.push(id);
  s.players[args.token] = id;
  return m;
}

function joinMatch(s, m, args) {
  m.p2 = {
    token: args.token, statsToken: args.statsToken || null,
    city: args.city.trim(), name: args.name?.trim() || null,
    answers: emptyAnswers(), score: 0, lastSeen: now(),
  };
  m.status = "playing";
  m.startedAt = now() + COUNTDOWN_MS;
  s.queue = s.queue.filter((id) => id !== m.id);
  s.players[args.token] = m.id;
  return m;
}

function cancelWaiting(s, m) {
  if (m.status !== "waiting") return;
  m.status = "cancelled";
  s.queue = s.queue.filter((q) => q !== m.id);
}

function cleanupMatches(s) {
  for (const m of Object.values(s.matches)) {
    if (m.status === "waiting" && !isFreshWaiting(m)) cancelWaiting(s, m);
  }
  s.queue = s.queue.filter(
    (id) => s.matches[id] && s.matches[id].status === "waiting" && s.matches[id].kind === "public",
  );
}

function activeMatchFor(s, token) {
  let m = s.matches[s.players[token]] || null;
  if (!m || (m.status !== "waiting" && m.status !== "playing")) {
    const mine = Object.values(s.matches)
      .filter(
        (x) =>
          (x.p1.token === token || (x.p2 && x.p2.token === token)) &&
          (x.status === "waiting" || x.status === "playing"),
      )
      .sort((a, b) => a.id - b.id);
    m = mine.find((x) => x.status === "playing") || mine[mine.length - 1] || null;
    if (m) s.players[token] = m.id;
  }
  if (!m) return null;
  if (m.status === "waiting" && !isFreshWaiting(m)) {
    cancelWaiting(s, m);
    return null;
  }
  if (m.status === "playing" && m.startedAt && now() > m.startedAt + TOTAL_MS + 30_000) {
    maybeFinalize(s, m);
    return null;
  }
  return m;
}

function cancelOwnWaitingExcept(s, token, exceptId) {
  for (const m of Object.values(s.matches)) {
    if (m.status === "waiting" && m.p1.token === token && m.id !== exceptId) {
      cancelWaiting(s, m);
    }
  }
}

/**
 * Re-purpose the player's waiting room for the newly chosen intent
 * (public queue <-> private challenge), keeping the invite code.
 */
function refreshWaiting(s, m, args, kind) {
  m.kind = kind;
  m.mode = args.mode || m.mode;
  m.seed =
    m.mode === "daily"
      ? `smart:${args.dateKey}`
      : args.mode === "free" && m.seed.startsWith("smart:")
        ? `smart-free:${now()}:${Math.random()}`
        : m.seed;
  m.dateKey = args.dateKey || m.dateKey;
  m.p1.statsToken = args.statsToken || m.p1.statsToken;
  m.p1.city = args.city.trim();
  m.p1.name = args.name?.trim() || null;
  m.p1.lastSeen = now();
  s.queue = s.queue.filter((q) => q !== m.id);
  if (kind === "public") s.queue.push(m.id);
  s.players[args.token] = m.id;
  return m;
}

/** Join the oldest fresh public waiter, whatever their city. */
function joinWaitingOpponent(s, args) {
  const waiting = Object.values(s.matches)
    .filter(
      (m) =>
        m.status === "waiting" &&
        m.kind === "public" &&
        m.p1.token !== args.token &&
        isFreshWaiting(m),
    )
    .sort((a, b) => a.id - b.id);
  const pick = waiting[0];
  return pick ? joinMatch(s, pick, args) : null;
}

const actions = {
  findMatch(s, args) {
    cleanupMatches(s);
    const mine = activeMatchFor(s, args.token);
    if (mine && mine.status === "playing") {
      const me = mine.p1.token === args.token ? mine.p1 : mine.p2;
      if (me) me.lastSeen = now();
      return stateFor(s, mine, args.token);
    }
    if (mine && mine.status === "waiting") {
      // Never just hand the waiting room back (that is how two searchers
      // stayed invisible to each other): refresh it into the public queue,
      // then merge with any other waiting player.
      const refreshed = refreshWaiting(s, mine, args, "public");
      cancelOwnWaitingExcept(s, args.token, refreshed.id);
      const joined = joinWaitingOpponent(s, args);
      if (joined) {
        cancelWaiting(s, refreshed);
        return stateFor(s, joined, args.token);
      }
      return stateFor(s, refreshed, args.token);
    }
    const joined = joinWaitingOpponent(s, args);
    if (joined) return stateFor(s, joined, args.token);
    return stateFor(s, createMatch(s, args, "public"), args.token);
  },

  createChallenge(s, args) {
    cleanupMatches(s);
    const mine = activeMatchFor(s, args.token);
    if (mine && mine.status === "playing") return stateFor(s, mine, args.token);
    if (mine && mine.status === "waiting") {
      const refreshed = refreshWaiting(s, mine, args, "challenge");
      cancelOwnWaitingExcept(s, args.token, refreshed.id);
      return stateFor(s, refreshed, args.token);
    }
    return stateFor(s, createMatch(s, args, "challenge"), args.token);
  },

  joinChallenge(s, args) {
    cleanupMatches(s);
    const m = s.matches[s.codes[String(args.code).trim().toUpperCase()]];
    if (!m || m.status === "cancelled" || m.status === "done") {
      return { ...emptyState(), error: "not_found" };
    }
    if (m.p1.token === args.token || (m.p2 && m.p2.token === args.token)) {
      return { ...stateFor(s, m, args.token), error: "own" };
    }
    if (m.status !== "waiting" || m.p2) return { ...emptyState(), error: "full" };
    const mine = activeMatchFor(s, args.token);
    if (mine && mine.status === "playing") return { ...emptyState(), error: "full" };
    const joined = joinMatch(s, m, args);
    if (mine && mine.status === "waiting") cancelWaiting(s, mine);
    cancelOwnWaitingExcept(s, args.token, joined.id);
    return { ...stateFor(s, joined, args.token), error: null };
  },

  matchmakingStatus(s) {
    cleanupMatches(s);
    const presence = presenceCounts(s, null);
    return {
      playersOnline: presence.playersOnline,
      searchingCount: presence.searchingCount,
      serverNow: now(),
    };
  },

  matchState(s, args) {
    const m = s.matches[args.matchId];
    if (!m) return emptyState();
    const me = m.p1.token === args.token ? m.p1 : m.p2 && m.p2.token === args.token ? m.p2 : null;
    // Only the two participants may read a match (ids are sequential).
    if (!me) return emptyState();
    me.lastSeen = now();
    return stateFor(s, maybeFinalize(s, m), args.token);
  },

  submitAnswer(s, args) {
    const m = s.matches[args.matchId];
    if (!m) return emptyState();
    const me = m.p1.token === args.token ? m.p1 : m.p2 && m.p2.token === args.token ? m.p2 : null;
    if (!me) return emptyState();
    if (m.status === "playing" && m.startedAt) {
      const roundStart = m.startedAt + args.qIndex * ROUND_MS;
      const answerEnd = roundStart + ANSWER_MS;
      // Accept during the answer window (+2s network grace); a late
      // timeout report (0 points) is accepted until the round ends.
      const inWindow = now() >= roundStart - 1500 && now() <= answerEnd + 2000;
      const lateZero = args.points === 0 && now() <= roundStart + ROUND_MS + 2000;
      if ((inWindow || lateZero) && me.answers[args.qIndex] === null) {
        const remaining = Math.max(0, (answerEnd - now()) / 1000);
        const cap = now() > answerEnd ? 0 : 100 + Math.ceil(remaining) * 5 + 5;
        me.answers[args.qIndex] = Math.min(args.points, cap);
        me.score = me.answers.reduce((sum, a) => sum + (a ?? 0), 0);
        me.lastSeen = now();
      }
    }
    return stateFor(s, maybeFinalize(s, m), args.token);
  },

  cancelMatch(s, args) {
    const m = s.matches[args.matchId];
    if (m && m.status === "waiting" && m.p1.token === args.token) {
      m.status = "cancelled";
      s.queue = s.queue.filter((q) => q !== m.id);
      return { ok: true };
    }
    return { ok: false };
  },

  submitCityBattle(s, args) {
    const dateKey = args.dateKey || utcDateKey();
    awardCity(s, {
      city: args.city.trim(), dateKey, points: args.points,
      correct: args.correct || 0, won: Boolean(args.won), token: args.token,
    });
    return { rows: cityBoard(s, dateKey, 20) };
  },

  cityLeaderboard(s, args) {
    const key = args.scope === "all" ? "all" : args.dateKey || utcDateKey();
    return { rows: cityBoard(s, key, args.limit || 20) };
  },

  submitScore(s, args) {
    const id = ++s.scoreSeq;
    const row = {
      id, city: args.city.trim(), name: args.name?.trim() || null, score: args.score,
      mode: args.mode, dateKey: args.dateKey, dabs: args.dabs,
      created_at: new Date().toISOString(),
    };
    (s.scores[args.dateKey] || (s.scores[args.dateKey] = [])).push(row);
    return { id };
  },

  leaderboard(s, args) {
    const all = (s.scores[args.dateKey] || []).filter((r) => r.mode === "daily");
    const rows = all
      .filter((r) => !args.city || r.city === args.city)
      .sort((a, b) => b.score - a.score || a.dabs - b.dabs || a.id - b.id)
      .slice(0, args.limit || 20)
      .map(({ mode, dateKey, ...rest }) => rest);
    return { rows, totalToday: all.length };
  },

  submitRareAnswers(s, args) {
    const counts = [];
    for (const a of args.answers) {
      const field = `${a.promptId}|${a.answerNorm}`;
      const count = (s.rare[field] || 0) + 1;
      s.rare[field] = count;
      counts.push({ promptId: a.promptId, count });
    }
    return { counts };
  },
};

// ---------- Durable Object: single serialized state holder ----------
export class GamesBackend {
  constructor(state) {
    this.storage = state.storage;
    this.cache = null;
  }

  async load() {
    if (!this.cache) {
      this.cache = (await this.storage.get("state")) || freshState();
    }
    return this.cache;
  }

  async fetch(request) {
    const { action, args } = await request.json();
    const fn = actions[action];
    const validate = VALIDATORS[action];
    if (!fn || !validate) {
      return Response.json({ error: `unknown action: ${action}` }, { status: 404 });
    }
    if (!validate(args || {})) {
      return Response.json({ error: "invalid_args" }, { status: 400 });
    }
    const s = await this.load();
    prune(s);
    const data = fn(s, args || {});
    await this.storage.put("state", s);
    return Response.json({ data });
  }
}

// ---------- Worker entry: CORS + routing ----------
function corsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  const allowed = (env.ALLOWED_ORIGINS || DEFAULT_ORIGINS)
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  const headers = { Vary: "Origin" };
  if (origin && (allowed.includes("*") || allowed.includes(origin))) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "POST, GET, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }
    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/health")) {
      return Response.json(
        { ok: true, service: "madinatak-azka-api", actions: Object.keys(actions) },
        { headers: cors },
      );
    }
    if (request.method !== "POST" || (url.pathname !== "/actions" && url.pathname !== "/")) {
      return Response.json({ error: "not_found" }, { status: 404, headers: cors });
    }
    const body = await request.text();
    if (body.length > 16_384) {
      return Response.json({ error: "payload_too_large" }, { status: 413, headers: cors });
    }
    try {
      JSON.parse(body);
    } catch {
      return Response.json({ error: "invalid_json" }, { status: 400, headers: cors });
    }
    const stub = env.GAMES.get(env.GAMES.idFromName("main"));
    const res = await stub.fetch("https://games-backend/actions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    return out;
  },
};

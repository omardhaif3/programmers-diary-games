// «مدينتك أذكى؟» — match server (Render Node service / Vercel Serverless)
// Implements the same action protocol the web client uses:
//   POST /actions  { "action": "findMatch", "args": { ... } }  ->  { "data": ... }
// (vercel.json rewrites /actions to this function; server.js mounts it on Render.)
//
// Storage: Upstash Redis / Vercel KV over REST when env vars are present
// (UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN, or the KV_REST_API_*
// pair Vercel injects). Without them it falls back to in-memory storage,
// which is correct for a single warm instance (the Render free service):
// matchmaking mutations are serialized through an in-process lock so two
// simultaneous searches can never create two invisible queue entries.
//
// Matchmaking invariants (the fix for "we both searched and never saw
// each other"):
//  - A waiting room is matchable only while its owner keeps polling
//    (lastSeen freshness), so closed tabs expire out of the queue and an
//    actively searching player never expires.
//  - findMatch never just hands back an existing waiting room: it refreshes
//    it into the public queue and merges with any other waiting player.
//    The client re-calls findMatch while searching, so even a past race
//    (two queue entries) heals within seconds.
//  - Pairing is oldest-first regardless of city (same-city rivals pair too).
//  - Switching between public search and challenge room re-purposes the
//    same waiting room instead of leaving a stale entry behind.

const ANSWER_MS = 10_000;
const ROUND_MS = 13_500;
const TOTAL_MS = ROUND_MS * 5;
const COUNTDOWN_MS = 3_500;
const PUBLIC_FRESH_MS = 45_000;
const CHALLENGE_FRESH_MS = 3 * 60_000;
const ONLINE_FRESH_MS = 45_000;

// ---------- storage layer ----------
const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
const useRedis = Boolean(REDIS_URL && REDIS_TOKEN);

async function redis(cmd) {
  const res = await fetch(REDIS_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmd),
  });
  const body = await res.json();
  if (body.error) throw new Error(body.error);
  return body.result;
}

// In-memory fallback (per warm instance).
const mem = globalThis.__gpMem || (globalThis.__gpMem = new Map());
const memGet = (k) => (mem.has(k) ? mem.get(k) : null);

const store = {
  async get(k) {
    return useRedis ? redis(["GET", k]) : memGet(k);
  },
  async set(k, v) {
    if (useRedis) await redis(["SET", k, v]);
    else mem.set(k, v);
  },
  async del(k) {
    if (useRedis) await redis(["DEL", k]);
    else mem.delete(k);
  },
  async incr(k) {
    if (useRedis) return redis(["INCR", k]);
    const v = Number(memGet(k) || 0) + 1;
    mem.set(k, String(v));
    return v;
  },
  async lpush(k, v) {
    if (useRedis) await redis(["LPUSH", k, v]);
    else mem.set(k, [v, ...(memGet(k) || [])]);
  },
  async lrange(k) {
    return useRedis ? redis(["LRANGE", k, 0, -1]) : memGet(k) || [];
  },
  async lrem(k, v) {
    if (useRedis) await redis(["LREM", k, 0, v]);
    else mem.set(k, (memGet(k) || []).filter((x) => x !== v));
  },
  async hgetall(k) {
    if (useRedis) {
      const flat = await redis(["HGETALL", k]);
      const out = {};
      for (let i = 0; i < flat.length; i += 2) out[flat[i]] = flat[i + 1];
      return out;
    }
    return memGet(k) || {};
  },
  async hset(k, field, v) {
    if (useRedis) await redis(["HSET", k, field, v]);
    else mem.set(k, { ...(memGet(k) || {}), [field]: v });
  },
  async sadd(k, v) {
    if (useRedis) await redis(["SADD", k, v]);
    else {
      const s = new Set(memGet(k) || []);
      s.add(v);
      mem.set(k, [...s]);
    }
  },
  async smembers(k) {
    return useRedis ? redis(["SMEMBERS", k]) : memGet(k) || [];
  },
  async scard(k) {
    return useRedis ? redis(["SCARD", k]) : (memGet(k) || []).length;
  },
};

// Serialize matchmaking mutations within this process. With the in-memory
// store (Render single instance) this makes queue operations atomic; with
// Redis it still prevents same-instance races, and the merge-on-refind
// logic heals any cross-instance race.
let lockChain = Promise.resolve();
function serialized(fn) {
  const run = lockChain.then(fn, fn);
  lockChain = run.then(
    () => {},
    () => {},
  );
  return run;
}

// ---------- helpers ----------
const now = () => Date.now();
const emptyAnswers = () => [null, null, null, null, null];
function makeCode() {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}
async function loadMatch(id) {
  const raw = await store.get(`gp:match:${id}`);
  return raw ? JSON.parse(raw) : null;
}
async function saveMatch(m) {
  await store.set(`gp:match:${m.id}`, JSON.stringify(m));
  await store.set(`gp:code:${m.code}`, String(m.id));
  await store.sadd("gp:matches", String(m.id));
}
async function allMatches() {
  if (!useRedis) {
    const out = [];
    for (const [k, v] of mem.entries()) {
      if (k.startsWith("gp:match:")) {
        try {
          out.push(JSON.parse(v));
        } catch {
          /* ignore corrupt entry */
        }
      }
    }
    return out.sort((a, b) => a.id - b.id);
  }
  const ids = await store.smembers("gp:matches");
  const out = [];
  for (const id of ids) {
    const m = await loadMatch(id);
    if (m) out.push(m);
  }
  return out.sort((a, b) => a.id - b.id);
}

function isFreshWaiting(m, at = now()) {
  if (!m || m.status !== "waiting") return false;
  const freshMs = m.kind === "public" ? PUBLIC_FRESH_MS : CHALLENGE_FRESH_MS;
  return at - m.p1.lastSeen <= freshMs;
}

async function presenceCounts(forMatch) {
  const at = now();
  const online = new Set();
  let searchingCount = 0;
  let queuePosition = 0;
  for (const m of await allMatches()) {
    if (m.status === "waiting" && isFreshWaiting(m, at)) {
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
  if (!forMatch || forMatch.status !== "waiting" || forMatch.kind !== "public") {
    queuePosition = 0;
  }
  return { playersOnline: online.size, searchingCount, queuePosition };
}

async function stateFor(m, token) {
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
    ...(await presenceCounts(m)),
  };
}
const emptyState = () => ({
  matchId: null, code: null, status: "none", kind: null, mode: null, seed: null,
  startedAt: null, serverNow: now(), opponentCity: null, opponentName: null,
  opponentScore: 0, opponentAnswers: emptyAnswers(), opponentLastSeen: 0,
  myScore: 0, myAnswers: emptyAnswers(), awarded: false,
  playersOnline: 0, searchingCount: 0, queuePosition: 0,
});

async function awardCity({ city, dateKey, points, correct, won, token }) {
  for (const key of [dateKey, "all"]) {
    const all = await store.hgetall(`gp:stats:${key}`);
    const row = all[city] ? JSON.parse(all[city]) : { points: 0, correct: 0, games: 0, wins: 0 };
    row.points += points;
    row.correct += correct;
    row.games += 1;
    row.wins += won ? 1 : 0;
    await store.hset(`gp:stats:${key}`, city, JSON.stringify(row));
    if (token) await store.sadd(`gp:players:${key}:${city}`, token);
  }
}

async function cityBoard(dateKey, limit) {
  const all = await store.hgetall(`gp:stats:${dateKey}`);
  const rows = [];
  for (const [city, raw] of Object.entries(all)) {
    const r = JSON.parse(raw);
    rows.push({
      city,
      points: r.points,
      correct: r.correct,
      players: await store.scard(`gp:players:${dateKey}:${city}`),
      games: r.games,
      wins: r.wins,
      winRate: r.games > 0 ? Math.round((r.wins / r.games) * 100) : 0,
    });
  }
  rows.sort((a, b) => b.points - a.points || b.correct - a.correct || b.wins - a.wins);
  return rows.slice(0, limit);
}

async function maybeFinalize(m) {
  if (m.status !== "playing" || m.awarded || !m.p2) return m;
  const bothDone =
    m.p1.answers.every((a) => a !== null) && m.p2.answers.every((a) => a !== null);
  const timeUp = m.startedAt && now() > m.startedAt + TOTAL_MS + 5_000;
  if (!bothDone && !timeUp) return m;
  m.status = "done";
  m.awarded = true;
  await saveMatch(m);
  const correct = (p) => p.answers.filter((a) => (a ?? 0) > 0).length;
  await awardCity({
    city: m.p1.city, dateKey: m.dateKey, points: m.p1.score,
    correct: correct(m.p1), won: m.p1.score > m.p2.score,
    token: m.p1.statsToken || m.p1.token,
  });
  await awardCity({
    city: m.p2.city, dateKey: m.dateKey, points: m.p2.score,
    correct: correct(m.p2), won: m.p2.score > m.p1.score,
    token: m.p2.statsToken || m.p2.token,
  });
  return m;
}

async function createMatch(args, kind) {
  const id = await store.incr("gp:seq");
  const m = {
    id,
    code: makeCode(),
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
      city: args.city, name: args.name || null,
      answers: emptyAnswers(), score: 0, lastSeen: now(),
    },
    p2: null,
  };
  await saveMatch(m);
  if (kind === "public") await store.lpush("gp:queue", String(id));
  await store.set(`gp:player:${args.token}`, String(id));
  return m;
}

async function joinMatch(m, args) {
  m.p2 = {
    token: args.token, statsToken: args.statsToken || null,
    city: args.city, name: args.name || null,
    answers: emptyAnswers(), score: 0, lastSeen: now(),
  };
  m.status = "playing";
  m.startedAt = now() + COUNTDOWN_MS;
  await saveMatch(m);
  await store.lrem("gp:queue", String(m.id));
  await store.set(`gp:player:${args.token}`, String(m.id));
  return m;
}

async function cancelWaiting(m) {
  if (m.status !== "waiting") return;
  m.status = "cancelled";
  await saveMatch(m);
  await store.lrem("gp:queue", String(m.id));
}

/** Expire waiting rooms whose owner stopped polling (closed tab, lost net). */
async function cleanupMatches() {
  const at = now();
  for (const m of await allMatches()) {
    if (m.status === "waiting" && !isFreshWaiting(m, at)) await cancelWaiting(m);
  }
  // Prune queue ids that no longer point at a fresh public waiter.
  const queue = await store.lrange("gp:queue");
  for (const id of queue) {
    const m = await loadMatch(id);
    if (!m || m.status !== "waiting" || m.kind !== "public") {
      await store.lrem("gp:queue", String(id));
    }
  }
}

async function activeMatchFor(token) {
  const id = await store.get(`gp:player:${token}`);
  let m = id ? await loadMatch(id) : null;
  if (!m || (m.status !== "waiting" && m.status !== "playing")) {
    // Fall back to a scan: the player pointer may be stale (older deploys,
    // merged rooms) while a waiting/playing room for this token exists.
    const mine = (await allMatches()).filter(
      (x) =>
        (x.p1.token === token || (x.p2 && x.p2.token === token)) &&
        (x.status === "waiting" || x.status === "playing"),
    );
    m = mine.find((x) => x.status === "playing") || mine[mine.length - 1] || null;
    if (m) await store.set(`gp:player:${token}`, String(m.id));
  }
  if (!m) return null;
  if (m.status === "waiting" && !isFreshWaiting(m)) {
    await cancelWaiting(m);
    return null;
  }
  if (m.status === "playing" && m.startedAt && now() > m.startedAt + TOTAL_MS + 30_000) {
    await maybeFinalize(m);
    return null;
  }
  return m;
}

/** Drop duplicate waiting rooms for one player (past races / stale intents). */
async function cancelOwnWaitingExcept(token, exceptId) {
  for (const m of await allMatches()) {
    if (m.status === "waiting" && m.p1.token === token && m.id !== exceptId) {
      await cancelWaiting(m);
    }
  }
}

/**
 * Re-purpose the player's waiting room for the newly chosen intent
 * (public queue <-> private challenge), refreshing identity fields and the
 * freshness heartbeat, keeping the invite code.
 */
async function refreshWaiting(m, args, kind) {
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
  m.p1.city = args.city;
  m.p1.name = args.name || null;
  m.p1.lastSeen = now();
  await saveMatch(m);
  await store.lrem("gp:queue", String(m.id));
  if (kind === "public") await store.lpush("gp:queue", String(m.id));
  await store.set(`gp:player:${args.token}`, String(m.id));
  return m;
}

/** Join the oldest fresh public waiter, whatever their city. */
async function joinWaitingOpponent(args) {
  const at = now();
  const waiting = (await allMatches()).filter(
    (m) =>
      m.status === "waiting" &&
      m.kind === "public" &&
      m.p1.token !== args.token &&
      isFreshWaiting(m, at),
  );
  const pick = waiting[0];
  if (!pick) return null;
  return joinMatch(pick, args);
}

// ---------- actions ----------
const actions = {
  async findMatch(args) {
    await cleanupMatches();
    const mine = await activeMatchFor(args.token);
    if (mine && mine.status === "playing") {
      const me = mine.p1.token === args.token ? mine.p1 : mine.p2;
      if (me) {
        me.lastSeen = now();
        await saveMatch(mine);
      }
      return stateFor(mine, args.token);
    }
    if (mine && mine.status === "waiting") {
      // Never just hand the waiting room back (that is how two searchers
      // stayed invisible to each other): refresh it into the public queue,
      // then merge with any other waiting player.
      const refreshed = await refreshWaiting(mine, args, "public");
      await cancelOwnWaitingExcept(args.token, refreshed.id);
      const joined = await joinWaitingOpponent(args);
      if (joined) {
        await cancelWaiting(refreshed);
        return stateFor(joined, args.token);
      }
      return stateFor(refreshed, args.token);
    }
    const joined = await joinWaitingOpponent(args);
    if (joined) return stateFor(joined, args.token);
    return stateFor(await createMatch(args, "public"), args.token);
  },

  async createChallenge(args) {
    await cleanupMatches();
    const mine = await activeMatchFor(args.token);
    if (mine && mine.status === "playing") return stateFor(mine, args.token);
    if (mine && mine.status === "waiting") {
      const refreshed = await refreshWaiting(mine, args, "challenge");
      await cancelOwnWaitingExcept(args.token, refreshed.id);
      return stateFor(refreshed, args.token);
    }
    return stateFor(await createMatch(args, "challenge"), args.token);
  },

  async joinChallenge(args) {
    await cleanupMatches();
    const id = await store.get(`gp:code:${String(args.code).toUpperCase()}`);
    const m = id ? await loadMatch(id) : null;
    if (!m || m.status === "cancelled" || m.status === "done") {
      return { ...emptyState(), error: "not_found" };
    }
    if (m.p1.token === args.token || (m.p2 && m.p2.token === args.token)) {
      return { ...(await stateFor(m, args.token)), error: "own" };
    }
    if (m.status !== "waiting" || m.p2) return { ...emptyState(), error: "full" };
    const mine = await activeMatchFor(args.token);
    if (mine && mine.status === "playing") return { ...emptyState(), error: "full" };
    const joined = await joinMatch(m, args);
    // Leave no ghost queue entry behind for the joiner.
    if (mine && mine.status === "waiting") await cancelWaiting(mine);
    await cancelOwnWaitingExcept(args.token, joined.id);
    return { ...(await stateFor(joined, args.token)), error: null };
  },

  async matchmakingStatus() {
    await cleanupMatches();
    const presence = await presenceCounts(null);
    return {
      playersOnline: presence.playersOnline,
      searchingCount: presence.searchingCount,
      serverNow: now(),
    };
  },

  async matchState(args) {
    let m = await loadMatch(args.matchId);
    if (!m) return emptyState();
    const me = m.p1.token === args.token ? m.p1 : m.p2 && m.p2.token === args.token ? m.p2 : null;
    // Only the two participants may read a match (ids are sequential).
    if (!me) return emptyState();
    me.lastSeen = now();
    await saveMatch(m);
    m = await maybeFinalize(m);
    return stateFor(m, args.token);
  },

  async submitAnswer(args) {
    let m = await loadMatch(args.matchId);
    if (!m) return emptyState();
    const me = m.p1.token === args.token ? m.p1 : m.p2 && m.p2.token === args.token ? m.p2 : null;
    if (!me) return emptyState();
    if (m.status === "playing" && m.startedAt) {
      const roundStart = m.startedAt + args.qIndex * ROUND_MS;
      const answerEnd = roundStart + ANSWER_MS;
      const inWindow = now() >= roundStart - 1500 && now() <= answerEnd + 2000;
      const lateZero = args.points === 0 && now() <= roundStart + ROUND_MS + 2000;
      if ((inWindow || lateZero) && me.answers[args.qIndex] === null) {
        const remaining = Math.max(0, (answerEnd - now()) / 1000);
        const cap = now() > answerEnd ? 0 : 100 + Math.ceil(remaining) * 5 + 5;
        me.answers[args.qIndex] = Math.min(args.points, cap);
        me.score = me.answers.reduce((s, a) => s + (a ?? 0), 0);
        me.lastSeen = now();
        await saveMatch(m);
      }
    }
    m = await maybeFinalize(m);
    return stateFor(m, args.token);
  },

  async cancelMatch(args) {
    const m = await loadMatch(args.matchId);
    if (m && m.status === "waiting" && m.p1.token === args.token) {
      await cancelWaiting(m);
      return { ok: true };
    }
    return { ok: false };
  },

  async submitCityBattle(args) {
    const dateKey = args.dateKey || new Date().toISOString().slice(0, 10);
    await awardCity({
      city: args.city, dateKey, points: args.points,
      correct: args.correct || 0, won: Boolean(args.won), token: args.token,
    });
    return { rows: await cityBoard(dateKey, 20) };
  },

  async cityLeaderboard(args) {
    const key = args.scope === "all" ? "all" : args.dateKey || new Date().toISOString().slice(0, 10);
    return { rows: await cityBoard(key, args.limit || 20) };
  },

  async submitScore(args) {
    const id = await store.incr("gp:score-seq");
    const row = {
      id, city: args.city, name: args.name || null, score: args.score,
      mode: args.mode, dateKey: args.dateKey, dabs: args.dabs,
      created_at: new Date().toISOString(),
    };
    await store.lpush(`gp:scores:${args.dateKey}`, JSON.stringify(row));
    return { id };
  },

  async leaderboard(args) {
    const raw = await store.lrange(`gp:scores:${args.dateKey}`);
    const all = raw.map((r) => JSON.parse(r)).filter((r) => r.mode === "daily");
    const rows = all
      .filter((r) => !args.city || r.city === args.city)
      .sort((a, b) => b.score - a.score || a.dabs - b.dabs || a.id - b.id)
      .slice(0, args.limit || 20)
      .map(({ mode, dateKey, ...rest }) => rest);
    return { rows, totalToday: all.length };
  },

  async submitRareAnswers(args) {
    const counts = [];
    for (const a of args.answers) {
      const field = `${a.promptId}|${a.answerNorm}`;
      const all = await store.hgetall("gp:rare");
      const count = Number(all[field] || 0) + 1;
      await store.hset("gp:rare", field, String(count));
      counts.push({ promptId: a.promptId, count });
    }
    return { counts };
  },
};

// Actions that mutate matchmaking state run under the in-process lock.
const SERIALIZED = new Set([
  "findMatch",
  "createChallenge",
  "joinChallenge",
  "matchState",
  "submitAnswer",
  "cancelMatch",
  "submitCityBattle",
]);

// ---------- CORS (GitHub Pages -> Render is cross-origin) ----------
const DEFAULT_ORIGINS = "https://omardhaif3.github.io";
function applyCors(req, res) {
  const origin = req.headers && (req.headers.origin || req.headers.Origin);
  const allowed = (process.env.ALLOWED_ORIGINS || DEFAULT_ORIGINS)
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  const isLocal =
    origin &&
    (origin.startsWith("http://localhost:") || origin.startsWith("http://127.0.0.1:"));
  if (origin && (allowed.includes("*") || allowed.includes(origin) || isLocal)) {
    if (typeof res.setHeader === "function") {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.setHeader("Access-Control-Max-Age", "86400");
      res.setHeader("Vary", "Origin");
    }
    return true;
  }
  return false;
}

export default async function handler(req, res) {
  applyCors(req, res);
  if (req.method === "OPTIONS") {
    if (typeof res.status === "function") res.status(204);
    if (typeof res.end === "function") res.end();
    else res.json({});
    return;
  }
  if (req.method === "GET") {
    res.status(200).json({ ok: true, service: "madinatak-azka-api", actions: Object.keys(actions) });
    return;
  }
  if (req.method !== "POST") {
    res.status(405).json({ error: "method_not_allowed" });
    return;
  }
  try {
    const { action, args } = req.body || {};
    const fn = actions[action];
    if (!fn) {
      res.status(404).json({ error: `unknown action: ${action}` });
      return;
    }
    const data = SERIALIZED.has(action)
      ? await serialized(() => fn(args || {}))
      : await fn(args || {});
    res.status(200).json({ data });
  } catch (e) {
    res.status(500).json({ error: String(e && e.message ? e.message : e) });
  }
}

// Test hooks (unused in production): direct action access + clean state.
export const __actions = actions;
export function __resetForTests() {
  mem.clear();
}

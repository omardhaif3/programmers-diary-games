// «ألعاب يوميات مبرمج» — Vercel Serverless API
// Implements the same action protocol the web client uses:
//   POST /actions  { "action": "findMatch", "args": { ... } }  ->  { "data": ... }
// (vercel.json rewrites /actions to this function.)
//
// Storage: Upstash Redis / Vercel KV over REST when env vars are present
// (UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN, or the KV_REST_API_*
// pair Vercel injects). Without them it falls back to in-memory storage,
// which works for a single warm instance (fine for trying it out; connect
// Upstash/KV for real multiplayer + persistent leaderboards).

const ANSWER_MS = 10_000;
const ROUND_MS = 13_500;
const TOTAL_MS = ROUND_MS * 5;
const COUNTDOWN_MS = 3_500;
const WAITING_TTL_MS = 3 * 60_000;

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
  async scard(k) {
    return useRedis ? redis(["SCARD", k]) : (memGet(k) || []).length;
  },
};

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
}
function stateFor(m, token) {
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
  };
}
const emptyState = () => ({
  matchId: null, code: null, status: "none", kind: null, mode: null, seed: null,
  startedAt: null, serverNow: now(), opponentCity: null, opponentName: null,
  opponentScore: 0, opponentAnswers: emptyAnswers(), opponentLastSeen: 0,
  myScore: 0, myAnswers: emptyAnswers(), awarded: false,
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
    correct: correct(m.p1), won: m.p1.score > m.p2.score, token: m.p1.token,
  });
  await awardCity({
    city: m.p2.city, dateKey: m.dateKey, points: m.p2.score,
    correct: correct(m.p2), won: m.p2.score > m.p1.score, token: m.p2.token,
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
      token: args.token, city: args.city, name: args.name || null,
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
    token: args.token, city: args.city, name: args.name || null,
    answers: emptyAnswers(), score: 0, lastSeen: now(),
  };
  m.status = "playing";
  m.startedAt = now() + COUNTDOWN_MS;
  await saveMatch(m);
  await store.lrem("gp:queue", String(m.id));
  await store.set(`gp:player:${args.token}`, String(m.id));
  return m;
}

async function activeMatchFor(token) {
  const id = await store.get(`gp:player:${token}`);
  if (!id) return null;
  const m = await loadMatch(id);
  if (!m || (m.status !== "waiting" && m.status !== "playing")) return null;
  if (m.status === "waiting" && now() - m.createdAt > WAITING_TTL_MS) {
    m.status = "cancelled";
    await saveMatch(m);
    await store.lrem("gp:queue", String(m.id));
    return null;
  }
  if (m.status === "playing" && m.startedAt && now() > m.startedAt + TOTAL_MS + 30_000) {
    await maybeFinalize(m);
    return null;
  }
  return m;
}

// ---------- actions ----------
const actions = {
  async findMatch(args) {
    const mine = await activeMatchFor(args.token);
    if (mine) return stateFor(mine, args.token);
    const queue = await store.lrange("gp:queue");
    let fallback = null;
    for (const id of queue.reverse()) {
      const m = await loadMatch(id);
      if (!m || m.status !== "waiting" || m.kind !== "public" || m.p1.token === args.token) continue;
      if (now() - m.createdAt > WAITING_TTL_MS) {
        m.status = "cancelled";
        await saveMatch(m);
        await store.lrem("gp:queue", String(m.id));
        continue;
      }
      if (m.p1.city !== args.city) return stateFor(await joinMatch(m, args), args.token);
      fallback = fallback || m;
    }
    if (fallback) return stateFor(await joinMatch(fallback, args), args.token);
    return stateFor(await createMatch(args, "public"), args.token);
  },

  async createChallenge(args) {
    const mine = await activeMatchFor(args.token);
    if (mine && mine.status === "waiting") return stateFor(mine, args.token);
    return stateFor(await createMatch(args, "challenge"), args.token);
  },

  async joinChallenge(args) {
    const id = await store.get(`gp:code:${String(args.code).toUpperCase()}`);
    const m = id ? await loadMatch(id) : null;
    if (!m || m.status === "cancelled" || m.status === "done") {
      return { ...emptyState(), error: "not_found" };
    }
    if (m.p1.token === args.token || (m.p2 && m.p2.token === args.token)) {
      return { ...stateFor(m, args.token), error: "own" };
    }
    if (m.status !== "waiting" || m.p2) return { ...emptyState(), error: "full" };
    return { ...stateFor(await joinMatch(m, args), args.token), error: null };
  },

  async matchState(args) {
    let m = await loadMatch(args.matchId);
    if (!m) return emptyState();
    const me = m.p1.token === args.token ? m.p1 : m.p2 && m.p2.token === args.token ? m.p2 : null;
    // Only the two participants may read a match (ids are sequential).
    if (!me) return emptyState();
    if (me) {
      me.lastSeen = now();
      await saveMatch(m);
    }
    m = await maybeFinalize(m);
    return stateFor(m, args.token);
  },

  async submitAnswer(args) {
    let m = await loadMatch(args.matchId);
    if (!m) return emptyState();
    const me = m.p1.token === args.token ? m.p1 : m.p2 && m.p2.token === args.token ? m.p2 : null;
    if (!me) return emptyState();
    if (me && m.status === "playing" && m.startedAt) {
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
      m.status = "cancelled";
      await saveMatch(m);
      await store.lrem("gp:queue", String(m.id));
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

export default async function handler(req, res) {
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
    const data = await fn(args || {});
    res.status(200).json({ data });
  } catch (e) {
    res.status(500).json({ error: String(e && e.message ? e.message : e) });
  }
}

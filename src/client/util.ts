// Shared helpers: seeded randomness, local progress storage, text normalizing.

export type Lang = "ar" | "en";
export type GameId = "smart" | "color" | "rare" | "place" | "draw";

export function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function rng(seedKey: string): () => number {
  let a = hashSeed(seedKey);
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(arr: T[], seedKey: string): T[] {
  const rand = rng(seedKey);
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = out[i] as T;
    out[i] = out[j] as T;
    out[j] = tmp;
  }
  return out;
}

export function todayKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function shiftKey(key: string, days: number): string {
  const [y = 1970, m = 1, d = 1] = key.split("-").map(Number);
  const dt = new Date(y, m - 1, d + days);
  return todayKey(dt);
}

// ---- Progress (streaks, bests, daily completion) in localStorage ----

export interface Progress {
  streak: number;
  lastDailyDate: string | null;
  best: Partial<Record<GameId, number>>;
  dailyDone: Partial<Record<GameId, { date: string; score: number }>>;
}

const PROGRESS_KEY = "yp_games_progress_v1";

export function loadProgress(): Progress {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (raw) return JSON.parse(raw) as Progress;
  } catch {
    /* storage unavailable */
  }
  return { streak: 0, lastDailyDate: null, best: {}, dailyDone: {} };
}

export function saveProgress(p: Progress): void {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}

/** Record a finished daily game; updates streak + best. Returns new progress. */
export function recordDaily(p: Progress, game: GameId, score: number): Progress {
  const today = todayKey();
  const next: Progress = {
    ...p,
    best: { ...p.best, [game]: Math.max(p.best[game] ?? 0, score) },
    dailyDone: { ...p.dailyDone },
  };
  const already = next.dailyDone[game];
  if (!already || already.date !== today) {
    next.dailyDone[game] = { date: today, score };
  } else if (score > already.score) {
    next.dailyDone[game] = { date: today, score };
  }
  if (p.lastDailyDate !== today) {
    next.streak = p.lastDailyDate === shiftKey(today, -1) ? p.streak + 1 : 1;
    next.lastDailyDate = today;
  }
  saveProgress(next);
  return next;
}

export function recordBest(p: Progress, game: GameId, score: number): Progress {
  if ((p.best[game] ?? 0) >= score) return p;
  const next: Progress = { ...p, best: { ...p.best, [game]: score } };
  saveProgress(next);
  return next;
}

export function loadSetting(key: string): string | null {
  try {
    return localStorage.getItem(`yp_games_${key}`);
  } catch {
    return null;
  }
}

export function saveSetting(key: string, value: string): void {
  try {
    localStorage.setItem(`yp_games_${key}`, value);
  } catch {
    /* ignore */
  }
}

// ---- Arabic-aware answer normalization for matching ----

export function normalizeAnswer(s: string): string {
  let out = s
    .trim()
    .toLowerCase()
    .replace(/[ً-ٰٟ]/g, "") // diacritics
    .replace(/ـ/g, "") // tatweel
    .replace(/[إأآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/\s+/g, " ");
  // Strip definite article for matching (الرياض ~ رياض), keep short words intact.
  out = out
    .split(" ")
    .map((w) => (w.startsWith("ال") && w.length > 4 ? w.slice(2) : w))
    .join(" ");
  return out;
}

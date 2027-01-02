import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { strings, type Strings } from "../i18n";
import {
  loadSetting,
  rng,
  saveSetting,
  seededShuffle,
  todayKey,
  type GameId,
  type Lang,
} from "../util";
import { Confetti, CountryCityPicker, GameHeader, ShareButtons } from "../components";
import {
  CATEGORY_LABELS,
  DIFFICULTY_LABELS,
  pickBankQuestions,
  recordSeenIds,
  seenBankIds,
  type Question,
} from "../questions";
import { ALL_CITIES, cityDisplay } from "../places";
import { api, type ApiResponse } from "../api";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();

const ACCENT = "#ffc93c";
const TIME_PER_Q = 10;
const ANSWER_MS = 10_000;
const ROUND_MS = 13_500;
const TOTAL_MS = ROUND_MS * 5;
const TRAINING_AFTER_S = 15;

type Phase = "setup" | "searching" | "preparing" | "live" | "botPlaying" | "botReveal" | "result";
type Mode = "daily" | "free";
type MatchState = ApiResponse<typeof api, "matchState">;
type CityRow = ApiResponse<typeof api, "cityLeaderboard">["rows"][number];

/** Persistent identity (distinct-player stats), stored across visits. */
function playerToken(): string {
  const existing = loadSetting("player_token");
  if (existing && existing.length >= 8) return existing;
  const token =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `p-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  saveSetting("player_token", token);
  return token;
}

/**
 * Match identity is per tab (sessionStorage): two tabs of one browser are
 * two searchers who can pair, instead of one identity that only ever sees
 * its own waiting room. Stats still count the persistent identity.
 */
function sessionToken(persistent: string): string {
  try {
    const existing = sessionStorage.getItem("yp_games_session");
    if (existing && existing.length >= 6) return `${persistent}.${existing}`;
    const suffix = Math.random().toString(36).slice(2, 12);
    sessionStorage.setItem("yp_games_session", suffix);
    return `${persistent}.${suffix}`;
  } catch {
    return `${persistent}.${Math.random().toString(36).slice(2, 12)}`;
  }
}

export function CityLeaderboard({
  lang,
  t,
  cityKey,
  today,
  limit = 20,
  onPlay,
}: {
  lang: Lang;
  t: Strings;
  cityKey: string;
  today: string;
  limit?: number;
  onPlay?: () => void;
}) {
  // All-time first: it never resets, so cities never "disappear" from the
  // default view. The daily board is one tap away and clearly labeled as
  // today-only (it resets at midnight by design).
  const [scope, setScope] = useState<"daily" | "all">("all");
  const board = useQuery({
    queryKey: ["city-leaderboard", scope, today, limit],
    queryFn: () => api.cityLeaderboard({ scope, dateKey: today, limit }),
    retry: false,
    refetchInterval: 10_000,
    refetchIntervalInBackground: true,
  });
  const rows: CityRow[] = board.data?.rows ?? [];
  const leader = rows[0];
  return (
    <section className="rounded-3xl bg-[var(--panel)] p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-display text-lg font-extrabold">🏆 {t.cityBoard}</h2>
        <div className="flex rounded-full bg-[var(--bg-deep)] p-1" role="tablist" aria-label={t.cityBoard}>
          {(["all", "daily"] as const).map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={scope === s}
              onClick={() => setScope(s)}
              className={`min-h-9 rounded-full px-3 text-sm font-black ${
                scope === s ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--dim)]"
              }`}
            >
              {s === "daily" ? t.boardDaily : t.boardAllTime}
            </button>
          ))}
        </div>
      </div>

      <p className="mb-3 text-center text-sm font-bold leading-relaxed text-[var(--dim)]">
        {scope === "daily" ? `🌅 ${t.boardDailyNote}` : `♾️ ${t.boardAllNote}`}
      </p>

      {onPlay && (
        <>
          <button
            type="button"
            onClick={onPlay}
            aria-label={`${t.playNow} — ${t.smartTitle}`}
            className="font-display flex min-h-16 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-l from-[#ffc93c] via-[#ff9a3c] to-[#ff5a5f] text-2xl font-black text-[#2a1e00] shadow-lg transition-transform active:scale-[0.98]"
          >
            <span aria-hidden>▶</span> {t.playNow}
          </button>
          <p className="mb-3 mt-2 text-center text-sm font-bold text-[var(--dim)]">{t.boardCtaHint}</p>
        </>
      )}

      {board.isError ? (
        <p className="py-3 text-center text-sm text-[var(--dim)]">{t.boardOffline}</p>
      ) : leader ? (
        <>
          <div className="rounded-[1.6rem] bg-gradient-to-br from-[#ffc93c] via-[#ff9a3c] to-[#ff5a5f] p-4 text-center text-[#2a1e00]">
            <div className="text-sm font-black">👑 {t.leadingCity} · {scope === "daily" ? t.boardDaily : t.boardAllTime}</div>
            <div className="font-display mt-1 text-4xl font-black leading-tight">
              {cityDisplay(leader.city, lang)}
            </div>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 font-black">
              <span>{leader.points} {t.totalPointsLabel}</span>
              <span>✓ {leader.correct} {t.correctAnswers}</span>
              <span>{leader.players} {t.playersLabel}</span>
              <span>{leader.winRate}٪ {t.winRate}</span>
            </div>
          </div>
          <div className="mt-3 overflow-hidden rounded-2xl">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[var(--bg-deep)] text-[var(--dim)]">
                  <th className="px-2 py-2 text-start font-bold">#</th>
                  <th className="px-2 py-2 text-start font-bold">{t.cityColumn}</th>
                  <th className="px-2 py-2 text-center font-bold">✓ {t.correctColumn}</th>
                  <th className="px-2 py-2 text-center font-bold">{t.pointsColumn}</th>
                  <th className="px-2 py-2 text-center font-bold">{t.playersColumn}</th>
                  <th className="px-2 py-2 text-center font-bold">{t.winColumn}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr
                    key={row.city}
                    className={
                      row.city === cityKey
                        ? "bg-[var(--accent)] font-black text-[var(--on-accent)]"
                        : i % 2
                          ? "bg-[var(--bg-deep)]/60"
                          : ""
                    }
                  >
                    <td className="font-display px-2 py-2 text-base font-black">{i === 0 ? "👑" : i + 1}</td>
                    <td className="max-w-28 truncate px-2 py-2 font-bold">{cityDisplay(row.city, lang)}</td>
                    <td className="px-2 py-2 text-center font-bold">{row.correct}</td>
                    <td className="font-display px-2 py-2 text-center text-base font-black">{row.points}</td>
                    <td className="px-2 py-2 text-center">{row.players}</td>
                    <td className="px-2 py-2 text-center">{row.winRate}٪</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-center text-xs font-bold text-[var(--dim)]">● {t.liveBoard}</p>
        </>
      ) : (
        <p className="py-3 text-center text-sm text-[var(--dim)]">
          {board.isPending ? "…" : scope === "daily" ? t.noLeaderYet : t.cityBoardEmpty}
        </p>
      )}
    </section>
  );
}

export function SmartGame({
  lang,
  dailyDoneScore,
  onBack,
  onDailyDone,
  onBest,
  initialCode,
}: {
  lang: Lang;
  dailyDoneScore: number | null;
  onBack: () => void;
  onDailyDone: (game: GameId, score: number) => void;
  onBest: (game: GameId, score: number) => void;
  initialCode?: string;
}) {
  const t = strings(lang);
  const today = todayKey();
  const queryClient = useQueryClient();
  const statsTokenRef = useRef<string>("");
  if (!statsTokenRef.current) statsTokenRef.current = playerToken();
  const tokenRef = useRef<string>("");
  if (!tokenRef.current) tokenRef.current = sessionToken(statsTokenRef.current);

  const [phase, setPhase] = useState<Phase>("setup");
  const [mode, setMode] = useState<Mode>(dailyDoneScore === null ? "daily" : "free");
  const [cityKey, setCityKey] = useState<string>(() => loadSetting("city") ?? "jeddah");
  const [name, setName] = useState<string>(() => loadSetting("player_name") ?? "");
  const [codeInput, setCodeInput] = useState<string>(
    (initialCode ?? "").toUpperCase().replace(/[^A-Z0-9]/g, ""),
  );
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  // The challenge panel («تحدَّ صديقاً») is the only place codes live:
  // create a room to get your own code, or enter a friend's code. A
  // ?challenge=CODE link opens it automatically with the code filled in.
  const [challengeOpen, setChallengeOpen] = useState<boolean>(!!initialCode);
  const [challengeMode, setChallengeMode] = useState<Mode | undefined>(undefined);
  const [searchError, setSearchError] = useState(false);
  const [match, setMatch] = useState<MatchState | null>(null);
  const [searchKind, setSearchKind] = useState<"public" | "challenge">("public");
  const [searchStartedAt, setSearchStartedAt] = useState(0);
  const [searchStartServer, setSearchStartServer] = useState<number | null>(null);
  const [trainingDismissedAt, setTrainingDismissedAt] = useState(0);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const offsetRef = useRef(0);
  const [pickedByQ, setPickedByQ] = useState<Record<number, number>>({});
  const [gainByQ, setGainByQ] = useState<Record<number, number>>({});
  const submittedQRef = useRef<Set<number>>(new Set());
  const recordedRef = useRef(false);
  // Search sequence invalidates in-flight search calls after cancel/training,
  // so a late server reply can never resurrect a search the player left.
  const searchSeqRef = useRef(0);
  const searchInFlightRef = useRef(false);
  const matchRef = useRef<MatchState | null>(null);
  matchRef.current = match;
  // Question generation: one in-flight request per match; the set locks
  // when the round clock starts so it can never swap mid-match.
  const genRequestedRef = useRef<Set<number>>(new Set());
  const lockedRef = useRef<{ matchId: number; questions: Question[]; source: "ai" | "bank" } | null>(null);
  const dailySetRef = useRef<{ questions: Question[]; source: "ai" | "bank" } | null>(null);
  const dailyWarmedRef = useRef(false);

  // Training-opponent (bot) state
  const [opponentKey, setOpponentKey] = useState<string>("riyadh");
  const [botQuestions, setBotQuestions] = useState<Question[]>([]);
  const [botIndex, setBotIndex] = useState(0);
  const [botPicked, setBotPicked] = useState<number | null>(null);
  const [timeLeft, setTimeLeft] = useState(TIME_PER_Q);
  const [myScore, setMyScore] = useState(0);
  const [oppScore, setOppScore] = useState(0);
  const [myCorrect, setMyCorrect] = useState(0);
  const [lastGain, setLastGain] = useState<{ mine: number; bot: number; timedOut: boolean }>({
    mine: 0,
    bot: 0,
    timedOut: false,
  });
  const [submitted, setSubmitted] = useState(false);
  const [botSource, setBotSource] = useState<"ai" | "bank">("bank");
  const [opponentType, setOpponentType] = useState<"real" | "training">("real");
  const botPlanRef = useRef<{ correct: boolean; points: number }[]>([]);
  const timerRef = useRef<number | null>(null);

  const applyMatch = (m: MatchState, seq?: number) => {
    if (seq !== undefined && seq !== searchSeqRef.current) return;
    offsetRef.current = m.serverNow - Date.now();
    setSearchStartServer((prev) => prev ?? m.serverNow);
    // Pairing is one shared pool: a daily searcher can land in a free
    // match (and vice versa) so nobody waits alone. Adopt the match's
    // real mode so daily/best recording matches what was played.
    if (m.mode && (m.status === "playing" || m.status === "done")) setMode(m.mode);
    setMatch(m);
    if (m.status === "playing" || m.status === "done") {
      setPhase((p) => (p === "result" ? p : "live"));
    }
  };

  const joinArgs = (modeOverride?: Mode) => ({
    token: tokenRef.current,
    statsToken: statsTokenRef.current,
    city: cityKey,
    name: name.trim() ? name.trim() : undefined,
    mode: modeOverride ?? mode,
    dateKey: today,
    seenIds: seenBankIds(),
  });

  const requestSearch = async (kind: "public" | "challenge", modeOverride?: Mode) =>
    kind === "public"
      ? await api.findMatch(joinArgs(modeOverride))
      : await api.createChallenge(joinArgs(modeOverride));

  const startSearch = async (kind: "public" | "challenge", modeOverride?: Mode) => {
    if (modeOverride) setMode(modeOverride);
    const seq = ++searchSeqRef.current;
    setSearchError(false);
    setJoinError(null);
    setSearchKind(kind);
    setSearchStartedAt(Date.now());
    setSearchStartServer(null);
    setTrainingDismissedAt(0);
    setPickedByQ({});
    setGainByQ({});
    submittedQRef.current = new Set();
    recordedRef.current = false;
    lockedRef.current = null;
    setSubmitted(false);
    setOpponentType("real");
    setMatch(null);
    setPhase("searching");
    try {
      const m = await requestSearch(kind, modeOverride);
      applyMatch(m, seq);
      if (seq === searchSeqRef.current && m.status === "waiting") setPhase("searching");
    } catch {
      // Server asleep/unreachable: stay in searching; the retry loop below
      // reconnects automatically (first Render wake can take ~a minute).
      if (seq === searchSeqRef.current) setSearchError(true);
    }
  };

  /**
   * While searching, re-ask the server every few seconds. This is the
   * client half of the matchmaking fix: findMatch merges two waiting
   * rooms, so re-calling it guarantees two searchers meet even if both
   * created queue entries in a race or one had a stale room. It also
   * heartbeats our waiting entry so it never expires while we search,
   * and reconnects after a cold-start failure.
   */
  const refind = async (seq: number) => {
    if (searchInFlightRef.current || seq !== searchSeqRef.current) return;
    searchInFlightRef.current = true;
    try {
      const m = await requestSearch(searchKind);
      if (seq !== searchSeqRef.current) return;
      setSearchError(false);
      applyMatch(m, seq);
    } catch {
      if (seq === searchSeqRef.current) setSearchError(true);
    } finally {
      searchInFlightRef.current = false;
    }
  };
  const refindRef = useRef(refind);
  refindRef.current = refind;

  useEffect(() => {
    if (phase !== "searching") return;
    const seq = searchSeqRef.current;
    const id = window.setInterval(() => void refindRef.current(seq), 2_500);
    return () => window.clearInterval(id);
  }, [phase, searchKind]);

  // Returning to the tab: search/match state refreshes immediately instead
  // of waiting for throttled background timers.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (phase === "searching") void refindRef.current(searchSeqRef.current);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [phase]);

  const joinByCode = async () => {
    const code = codeInput.trim().toUpperCase();
    if (code.length < 4 || joining) return;
    const seq = ++searchSeqRef.current;
    if (challengeMode) setMode(challengeMode);
    setJoining(true);
    setJoinError(null);
    setSearchError(false);
    setSearchKind("challenge");
    setSearchStartedAt(Date.now());
    setSearchStartServer(null);
    setPickedByQ({});
    setGainByQ({});
    submittedQRef.current = new Set();
    recordedRef.current = false;
    lockedRef.current = null;
    setOpponentType("real");
    try {
      const m = await api.joinChallenge({ ...joinArgs(challengeMode), code });
      if (seq !== searchSeqRef.current) return;
      if (m.error === "not_found") setJoinError(t.codeNotFound);
      else if (m.error === "full") setJoinError(t.codeFull);
      else if (m.error === "own") {
        // Own code: the panel switches to the waiting view showing the
        // code to share, instead of joining against ourselves.
        setJoinError(t.codeOwn);
        applyMatch(m, seq);
        setPhase("searching");
      } else {
        setChallengeOpen(false);
        applyMatch(m, seq);
      }
    } catch {
      // Stay in the panel so the entered code is not lost; the server may
      // just be waking up — tapping join again reconnects.
      if (seq === searchSeqRef.current) setJoinError(t.matchError);
    } finally {
      setJoining(false);
    }
  };

  const openChallenge = (modeOverride?: Mode) => {
    setChallengeMode(modeOverride);
    setJoinError(null);
    setChallengeOpen(true);
  };

  const cancelSearch = () => {
    searchSeqRef.current += 1;
    if (match?.matchId && match.status === "waiting") {
      void api.cancelMatch({ matchId: match.matchId, token: tokenRef.current }).catch(() => {});
    }
    setMatch(null);
    setSearchError(false);
    setChallengeOpen(false);
    setPhase("setup");
  };

  // Once a real match starts, the challenge panel has done its job.
  useEffect(() => {
    if (phase === "live" || phase === "botPlaying") setChallengeOpen(false);
  }, [phase]);

  // Escape closes the panel (but not while a challenge room is waiting —
  // that takes the explicit cancel button so the room is cleaned up).
  useEffect(() => {
    if (!challengeOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && phase !== "searching") setChallengeOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [challengeOpen, phase]);

  const handleBack = () => {
    // Leaving while waiting must remove our queue entry, otherwise the
    // next searcher pairs with a ghost (and our own next search would
    // resurrect the stale room).
    searchSeqRef.current += 1;
    const current = matchRef.current;
    if (current?.matchId && current.status === "waiting") {
      void api
        .cancelMatch({ matchId: current.matchId, token: tokenRef.current })
        .catch(() => {});
    }
    onBack();
  };

  // Unmount (hub navigation) also cancels a waiting room.
  useEffect(
    () => () => {
      const current = matchRef.current;
      if (current?.matchId && current.status === "waiting") {
        void api
          .cancelMatch({ matchId: current.matchId, token: tokenRef.current })
          .catch(() => {});
      }
    },
    [],
  );

  // Lobby presence hint: who is online / searching right now.
  const presence = useQuery({
    queryKey: ["matchmaking-status"],
    queryFn: () => api.matchmakingStatus({}),
    enabled: phase === "setup",
    retry: false,
    refetchInterval: 5_000,
  });

  // Warm today's shared daily set while the player is on setup, so the
  // first daily match of the day does not wait for generation. Cached
  // server-side after the first generation of the day.
  useEffect(() => {
    if (phase !== "setup" || dailyWarmedRef.current) return;
    dailyWarmedRef.current = true;
    void api
      .generateQuestionSet({ token: tokenRef.current, mode: "daily", dateKey: today })
      .then((res) => {
        if (res.questions.length === 5) {
          dailySetRef.current = { questions: res.questions, source: res.source };
        }
      })
      .catch(() => {
        dailyWarmedRef.current = false;
      });
  }, [phase, today]);

  /**
   * Ask the server to generate this match's fresh question set as soon as
   * the room exists (while searching / during the VS countdown). The set
   * is stored on the match, so both players answer the same questions;
   * whichever client asks first triggers it, the other gets the same set.
   */
  useEffect(() => {
    const m = match;
    if (!m?.matchId || opponentType !== "real") return;
    if (m.status !== "waiting" && m.status !== "playing") return;
    if (m.questions.length === 5) return;
    if (genRequestedRef.current.has(m.matchId)) return;
    genRequestedRef.current.add(m.matchId);
    const matchId = m.matchId;
    void api
      .generateQuestionSet({
        token: tokenRef.current,
        mode: m.mode ?? mode,
        dateKey: today,
        seenIds: seenBankIds(),
        matchId,
      })
      .then((res) => {
        if (res.state && matchRef.current?.matchId === matchId) applyMatch(res.state);
      })
      .catch(() => {
        // Allow a retry on the next poll tick (server may be waking up).
        window.setTimeout(() => genRequestedRef.current.delete(matchId), 4_000);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match, opponentType]);

  // Poll live match state.
  const polling = (phase === "searching" || phase === "live" || phase === "result") && !!match?.matchId;
  const matchQuery = useQuery({
    queryKey: ["match-state", match?.matchId],
    queryFn: () => api.matchState({ matchId: match?.matchId ?? 0, token: tokenRef.current }),
    enabled: polling && opponentType === "real",
    refetchInterval: 900,
    refetchIntervalInBackground: true,
    retry: false,
  });
  useEffect(() => {
    if (matchQuery.data && matchQuery.data.matchId === match?.matchId) {
      setNowTick(Date.now());
      setSearchStartServer((prev) => prev ?? matchQuery.data.serverNow);
      offsetRef.current = matchQuery.data.serverNow - Date.now();
      if (
        matchQuery.data.mode &&
        (matchQuery.data.status === "playing" || matchQuery.data.status === "done")
      ) {
        setMode(matchQuery.data.mode);
      }
      setMatch(matchQuery.data);
      if (matchQuery.data.status === "playing") {
        setPhase((p) => (p === "searching" ? "live" : p));
      }
      if (
        (matchQuery.data.status === "cancelled" || matchQuery.data.status === "none") &&
        phase === "searching"
      ) {
        // Our room expired or was merged away: re-enter the queue at once.
        void refindRef.current(searchSeqRef.current);
      }
      if (matchQuery.data.awarded) {
        setSubmitted(true);
        queryClient.invalidateQueries({ queryKey: ["city-leaderboard"] });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchQuery.data]);

  // Tick for countdowns / synchronized rounds / search timer.
  useEffect(() => {
    if (phase !== "searching" && phase !== "live") return;
    const id = window.setInterval(() => setNowTick(Date.now()), 100);
    return () => window.clearInterval(id);
  }, [phase]);

  const serverNow = nowTick + offsetRef.current;
  const startedAt = match?.startedAt ?? null;
  const elapsed = startedAt !== null ? serverNow - startedAt : -1;
  const liveIndex = Math.min(4, Math.max(0, Math.floor(elapsed / ROUND_MS)));
  const inRound = elapsed >= 0 ? elapsed % ROUND_MS : 0;
  const answering = elapsed >= 0 && elapsed < TOTAL_MS && inRound < ANSWER_MS;
  const liveTimeLeft = Math.max(0, (ANSWER_MS - inRound) / 1000);
  // Server-attached set (AI or bank) is authoritative and identical for
  // both players. Only if generation never attached by the time the round
  // clock starts do both clients fall back to the same seed-derived bank
  // pick. The set locks at clock start and is recorded as seen.
  const serverQuestions = match?.questions.length === 5 ? match.questions : null;
  const questions: Question[] = (() => {
    if (match?.matchId && lockedRef.current?.matchId === match.matchId) {
      return lockedRef.current.questions;
    }
    if (serverQuestions) return serverQuestions;
    if (elapsed >= 0 && match?.seed) return pickBankQuestions(match.seed, []);
    return [];
  })();
  const questionsSource: "ai" | "bank" =
    match?.matchId && lockedRef.current?.matchId === match.matchId
      ? lockedRef.current.source
      : (match?.questionsSource ?? "bank");
  useEffect(() => {
    if (!match?.matchId || elapsed < 0 || questions.length !== 5) return;
    if (lockedRef.current?.matchId === match.matchId) return;
    lockedRef.current = {
      matchId: match.matchId,
      questions,
      source: serverQuestions ? (match.questionsSource ?? "bank") : "bank",
    };
    recordSeenIds(questions.map((q) => q.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match?.matchId, elapsed >= 0, questions.length]);

  const submitBattle = useMutation({
    mutationFn: (args: { points: number; won: boolean; correct: number }) =>
      api.submitCityBattle({
        city: cityKey,
        points: args.points,
        won: args.won,
        correct: args.correct,
        token: statsTokenRef.current,
        dateKey: today,
      }),
    onSuccess: () => {
      setSubmitted(true);
      queryClient.invalidateQueries({ queryKey: ["city-leaderboard"] });
    },
    onError: () => {
      /* static/offline: result still counts locally */
    },
  });

  const recordResult = (score: number) => {
    if (recordedRef.current) return;
    recordedRef.current = true;
    if (mode === "daily") onDailyDone("smart", score);
    else onBest("smart", score);
  };

  // Real match finished -> result screen.
  useEffect(() => {
    if (phase !== "live" || startedAt === null) return;
    if (elapsed >= TOTAL_MS || match?.status === "done") {
      const local = Object.values(gainByQ).reduce((s, g) => s + g, 0);
      const finalScore = Math.max(match?.myScore ?? 0, local);
      setMyScore(finalScore);
      setOppScore(match?.opponentScore ?? 0);
      setMyCorrect(
        (match?.myAnswers ?? []).filter((a) => (a ?? 0) > 0).length ||
          Object.values(gainByQ).filter((g) => g > 0).length,
      );
      recordResult(finalScore);
      setPhase("result");
      queryClient.invalidateQueries({ queryKey: ["city-leaderboard"] });
      const id = window.setTimeout(
        () => queryClient.invalidateQueries({ queryKey: ["city-leaderboard"] }),
        6000,
      );
      return () => window.clearTimeout(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, elapsed, match?.status]);

  // Timeout in a live round -> report 0 so the opponent sees the answer.
  useEffect(() => {
    if (phase !== "live" || elapsed < 0 || elapsed >= TOTAL_MS) return;
    if (!answering && pickedByQ[liveIndex] === undefined && !submittedQRef.current.has(liveIndex) && match?.matchId) {
      submittedQRef.current.add(liveIndex);
      setGainByQ((g) => ({ ...g, [liveIndex]: 0 }));
      void api
        .submitAnswer({ matchId: match.matchId, token: tokenRef.current, qIndex: liveIndex, points: 0 })
        .then(applyMatch)
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, answering, liveIndex]);

  const answerLive = (optionIndex: number, isCorrect: boolean) => {
    if (!match?.matchId || !answering || pickedByQ[liveIndex] !== undefined) return;
    const points = isCorrect ? 100 + Math.round(liveTimeLeft * 5) : 0;
    setPickedByQ((p) => ({ ...p, [liveIndex]: optionIndex }));
    setGainByQ((g) => ({ ...g, [liveIndex]: points }));
    submittedQRef.current.add(liveIndex);
    void api
      .submitAnswer({ matchId: match.matchId, token: tokenRef.current, qIndex: liveIndex, points })
      .then(applyMatch)
      .catch(() => {});
  };

  // ---- Training opponent (fallback only) ----
  const startTraining = async () => {
    searchSeqRef.current += 1;
    if (match?.matchId && match.status === "waiting") {
      void api.cancelMatch({ matchId: match.matchId, token: tokenRef.current }).catch(() => {});
    }
    setMatch(null);
    setChallengeOpen(false);
    setOpponentType("training");
    recordedRef.current = false;
    lockedRef.current = null;
    const seed = mode === "daily" ? `smart:${today}` : `smart-free:${Date.now()}`;
    const rand = rng(seed + ":bot");
    const skill = 0.5 + rand() * 0.35;
    botPlanRef.current = Array.from({ length: 5 }, () => {
      const correct = rand() < skill;
      return { correct, points: correct ? 100 + Math.round(rand() * 50) : 0 };
    });
    const opponents = ALL_CITIES.filter((c) => c.id !== cityKey && !c.id.includes("-"));
    const opp = opponents[Math.floor(rand() * opponents.length)];
    setOpponentKey(opp ? opp.id : "riyadh");
    setBotIndex(0);
    setBotPicked(null);
    setMyScore(0);
    setOppScore(0);
    setMyCorrect(0);
    setSubmitted(false);
    setTimeLeft(TIME_PER_Q);
    // Fresh AI set from the server when reachable (daily = today's shared
    // set); otherwise the rotating bank avoiding seen questions.
    setPhase("preparing");
    let qs: Question[] | null = null;
    let source: "ai" | "bank" = "bank";
    if (mode === "daily" && dailySetRef.current) {
      qs = dailySetRef.current.questions;
      source = dailySetRef.current.source;
    } else {
      try {
        const res = await Promise.race([
          api.generateQuestionSet({
            token: tokenRef.current,
            mode,
            dateKey: today,
            seenIds: seenBankIds(),
          }),
          new Promise<never>((_, reject) =>
            window.setTimeout(() => reject(new Error("timeout")), 8_000),
          ),
        ]);
        if (res.questions.length === 5) {
          qs = res.questions;
          source = res.source;
          if (mode === "daily") dailySetRef.current = { questions: qs, source };
        }
      } catch {
        /* offline/slow: bank fallback below */
      }
    }
    if (!qs) {
      qs =
        mode === "daily"
          ? pickBankQuestions(`daily:${today}`, [])
          : pickBankQuestions(seed, seenBankIds());
      source = "bank";
    }
    recordSeenIds(qs.map((q) => q.id));
    setBotQuestions(qs);
    setBotSource(source);
    setPhase("botPlaying");
  };

  const botQuestion = botQuestions[botIndex];
  const botOptions = useMemo(() => {
    if (!botQuestion) return [];
    const opts = (lang === "ar" ? botQuestion.optionsAr : botQuestion.optionsEn).map((label, i) => ({
      label,
      isCorrect: i === botQuestion.correct,
    }));
    return seededShuffle(opts, `smart-opts:${botQuestion.ar}:${botIndex}:${mode}`);
  }, [botQuestion, lang, botIndex, mode]);

  const settleBot = (pickedIndex: number | null, remaining: number) => {
    if (!botQuestion) return;
    const pickedOpt = pickedIndex !== null ? botOptions[pickedIndex] : undefined;
    const mine = pickedOpt?.isCorrect ? 100 + Math.round(remaining * 5) : 0;
    const bot = botPlanRef.current[botIndex]?.points ?? 0;
    setLastGain({ mine, bot, timedOut: pickedIndex === null });
    setMyScore((s) => s + mine);
    setOppScore((s) => s + bot);
    if (mine > 0) setMyCorrect((c) => c + 1);
    setPhase("botReveal");
  };

  useEffect(() => {
    if (phase !== "botPlaying") return;
    timerRef.current = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 0.1) {
          if (timerRef.current) window.clearInterval(timerRef.current);
          settleBot(null, 0);
          return 0;
        }
        return Math.round((prev - 0.1) * 10) / 10;
      });
    }, 100);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, botIndex]);

  const nextBot = () => {
    if (botIndex >= 4) {
      recordResult(myScore);
      submitBattle.mutate({ points: myScore, won: myScore > oppScore, correct: myCorrect });
      setPhase("result");
    } else {
      setBotIndex(botIndex + 1);
      setBotPicked(null);
      setTimeLeft(TIME_PER_Q);
      setPhase("botPlaying");
    }
  };

  // ---- Derived display values ----
  const isReal = opponentType === "real";
  const liveMyScore = Math.max(
    match?.myScore ?? 0,
    Object.values(gainByQ).reduce((s, g) => s + g, 0),
  );
  const displayMy = phase === "live" ? liveMyScore : myScore;
  const displayOpp = phase === "live" ? (match?.opponentScore ?? 0) : oppScore;
  const oppCity = isReal ? (match?.opponentCity ?? opponentKey) : opponentKey;
  const oppLabel = isReal
    ? `${match?.opponentName ? `${match.opponentName} · ` : ""}${t.realOpponent}`
    : t.opponentBot;
  const won = displayMy > displayOpp;
  const drew = displayMy === displayOpp;
  const maxBar = Math.max(displayMy, displayOpp, 1);
  // Server clock drives the search timer (robust if the device clock stalls).
  const searchSecs = Math.max(
    0,
    Math.floor((nowTick - searchStartedAt) / 1000),
    match && searchStartServer !== null
      ? Math.floor((match.serverNow - searchStartServer) / 1000)
      : 0,
  );
  const showTraining =
    searchSecs >= TRAINING_AFTER_S &&
    nowTick - trainingDismissedAt > TRAINING_AFTER_S * 1000;
  const opponentLeft =
    isReal &&
    phase === "live" &&
    (match?.opponentLastSeen ?? 0) > 0 &&
    serverNow - (match?.opponentLastSeen ?? 0) > 15_000;
  // Waiting inside the challenge panel (room created, friend not in yet):
  // the panel shows the code/share/cancel, so the generic searching
  // screen stays hidden behind it.
  const challengeWaiting = challengeOpen && phase === "searching" && searchKind === "challenge";

  const shareText =
    lang === "ar"
      ? `🏆 أذكى مدينة\n${cityDisplay(cityKey, lang)} ${displayMy} — ${displayOpp} ${cityDisplay(oppCity, lang)}\n${won ? "فزت ورفعت نقاط مدينتي!" : "مباراة قوية!"} تقدر تدافع عن مدينتك؟ من «مدينتك أذكى؟» — يوميات مبرمج`
      : `🏆 Smartest City\n${cityDisplay(cityKey, lang)} ${displayMy} — ${displayOpp} ${cityDisplay(oppCity, lang)}\n${won ? "I won and lifted my city!" : "A tough battle!"} Can you defend your city? From «Is Your City Smarter?» by Programmer's Diary`;

  const challengeShareText =
    lang === "ar"
      ? `⚔️ أتحداك في «أذكى مدينة»!\nافتح اللعبة، اضغط «تحدَّ صديقاً» ثم ادخل رمز التحدي: ${match?.code ?? ""}\nأنا ألعب باسم ${cityDisplay(cityKey, lang)} — من أذكى؟ من «مدينتك أذكى؟» — يوميات مبرمج`
      : `⚔️ I challenge you in Smartest City!\nOpen the game, tap “Challenge a friend”, then enter challenge code: ${match?.code ?? ""}\nI'm playing for ${cityDisplay(cityKey, lang)} — who's smarter? From «Is Your City Smarter?» by Programmer's Diary`;

  const raceBars = (
    <section className="rounded-3xl bg-[var(--panel)] p-4" aria-label={`${t.yourCity} ${displayMy} ${t.vs} ${displayOpp}`}>
      <div className="flex items-center justify-between gap-2 font-black">
        <span className="truncate">
          {cityDisplay(cityKey, lang)} <span className="text-[var(--dim)]">({t.yourCity}{name.trim() ? ` · ${name.trim()}` : ""})</span>
        </span>
        <span className="font-display text-2xl" style={{ color: ACCENT }}>{displayMy}</span>
      </div>
      <div className="mt-1 h-3 overflow-hidden rounded-full bg-[var(--bg-deep)]">
        <div className="h-full rounded-full transition-all duration-500" style={{ width: `${(displayMy / maxBar) * 100}%`, background: ACCENT }} />
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 font-black">
        <span className="truncate">
          {cityDisplay(oppCity, lang)} <span className="text-[var(--dim)]">({oppLabel})</span>
        </span>
        <span className="font-display text-2xl text-[#ff8fab]">{displayOpp}</span>
      </div>
      <div className="mt-1 h-3 overflow-hidden rounded-full bg-[var(--bg-deep)]">
        <div className="h-full rounded-full bg-[#ff5a5f] transition-all duration-500" style={{ width: `${(displayOpp / maxBar) * 100}%` }} />
      </div>
      {opponentLeft && <p className="mt-2 text-sm font-bold text-[var(--dim)]">{t.opponentLeft}</p>}
    </section>
  );

  const optionsGrid = (
    question: Question,
    opts: { label: string; isCorrect: boolean }[],
    picked: number | null,
    revealed: boolean,
    disabled: boolean,
    onPick: (i: number, isCorrect: boolean) => void,
  ) => (
    <div className="grid grid-cols-2 gap-2">
      {opts.map((opt, i) => {
        const isPicked = picked === i;
        const bg = revealed
          ? opt.isCorrect
            ? "#00b8a9"
            : isPicked
              ? "#ff5a5f"
              : "var(--panel)"
          : isPicked
            ? ACCENT
            : "var(--panel)";
        const letter = lang === "ar" ? ["أ", "ب", "ج", "د"][i] : ["A", "B", "C", "D"][i];
        return (
          <button
            key={`${question.ar}-${opt.label}`}
            type="button"
            disabled={disabled}
            onClick={() => onPick(i, opt.isCorrect)}
            aria-pressed={isPicked}
            className={`font-display flex min-h-16 items-center gap-2.5 rounded-2xl px-3.5 py-3 text-start text-lg font-extrabold active:scale-[0.97] disabled:opacity-100 ${
              isPicked ? "option-pop" : ""
            }`}
            style={{
              background: bg,
              color: revealed && (opt.isCorrect || isPicked) ? "#ffffff" : isPicked ? "#2a1e00" : "var(--text)",
              boxShadow: isPicked
                ? "0 0 0 3px rgba(255,201,60,0.45), 0 10px 22px rgba(0,0,0,0.28)"
                : "inset 0 0 0 1px var(--border)",
            }}
          >
            <span
              aria-hidden
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-black"
              style={{
                background:
                  revealed && (opt.isCorrect || isPicked)
                    ? "rgba(255,255,255,0.25)"
                    : isPicked
                      ? "rgba(42,30,0,0.18)"
                      : "var(--bg-deep)",
                color: "inherit",
              }}
            >
              {revealed && opt.isCorrect ? "✓" : revealed && isPicked ? "✗" : letter}
            </span>
            <span className="min-w-0 flex-1 leading-snug">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );

  const questionChips = (question: Question, source: "ai" | "bank") => (
    <div className="flex flex-wrap items-center justify-center gap-1.5 text-sm font-black">
      <span className="rounded-full bg-[var(--panel)] px-3 py-1">
        {CATEGORY_LABELS[question.category].icon}{" "}
        {lang === "ar" ? CATEGORY_LABELS[question.category].ar : CATEGORY_LABELS[question.category].en}
      </span>
      <span className="rounded-full bg-[var(--panel)] px-3 py-1 text-[var(--dim)]">
        {lang === "ar" ? DIFFICULTY_LABELS[question.difficulty].ar : DIFFICULTY_LABELS[question.difficulty].en}
      </span>
      <span
        className="rounded-full px-3 py-1"
        style={
          source === "ai"
            ? { background: "linear-gradient(135deg,#7c5cff,#00b8a9)", color: "#ffffff" }
            : { background: "var(--panel)", color: "var(--dim)" }
        }
      >
        {source === "ai" ? `✨ ${t.aiQuestions}` : `🔀 ${t.freshQuestions}`}
      </span>
    </div>
  );

  const liveQuestion = questions[liveIndex];
  const liveOptions = useMemo(() => {
    if (!liveQuestion) return [];
    const opts = (lang === "ar" ? liveQuestion.optionsAr : liveQuestion.optionsEn).map((label, i) => ({
      label,
      isCorrect: i === liveQuestion.correct,
    }));
    return seededShuffle(opts, `smart-opts:${match?.seed ?? ""}:${liveQuestion.id}:${liveIndex}`);
  }, [liveQuestion, lang, liveIndex, match?.seed]);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-4 px-4 pb-safe">
      <Confetti show={phase === "result" && won} />
      <GameHeader t={t} title={t.smartTitle} accent={ACCENT} onBack={handleBack} />

      {phase === "setup" && (
        <>
          <section className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-[#ffc93c] via-[#ff9a3c] to-[#ff5a5f] p-5 text-center text-[#2a1e00] shadow-xl">
            <span className="absolute -top-8 end-2 text-[7rem] leading-none opacity-15" aria-hidden>🏆</span>
            <div className="font-display relative text-5xl font-black leading-tight">
              5 ⚔️ 10{t.secondsShort}
            </div>
            <p className="relative mx-auto mt-2 max-w-md font-bold leading-relaxed">{t.smartHow}</p>
            <p className="relative mx-auto mt-2 w-fit rounded-full bg-[#2a1e00] px-4 py-1.5 font-black text-white">
              {t.newQuestionsEveryMatch}
            </p>
            <div className="relative mt-4 grid grid-cols-3 gap-2 text-sm font-black">
              {[
                { icon: "🌍", label: t.stepCountry },
                { icon: "🔎", label: t.stepSearch },
                { icon: "👑", label: t.stepWin },
              ].map((step, i) => (
                <div key={step.label} className="rounded-2xl bg-white/35 px-2 py-2.5">
                  <div className="text-xl" aria-hidden>{step.icon}</div>
                  <div className="mt-0.5 leading-tight">
                    {i + 1}. {step.label}
                  </div>
                </div>
              ))}
            </div>
            <div
              className="relative mx-auto mt-4 flex w-fit max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-full bg-[#2a1e00] px-4 py-2 font-black text-white"
              role="status"
              aria-live="polite"
            >
              <span className="live-dot h-2.5 w-2.5 shrink-0 rounded-full bg-[#2ee59d]" aria-hidden />
              {presence.data ? (
                presence.data.searchingCount > 0 ? (
                  <span>
                    {presence.data.searchingCount} {t.searchingNow} · {presence.data.playersOnline}{" "}
                    {t.playersOnlineNow}
                  </span>
                ) : (
                  <span>
                    {presence.data.playersOnline} {t.playersOnlineNow} · {t.beFirstSearcher}
                  </span>
                )
              ) : (
                <span>{t.connectingServer}</span>
              )}
            </div>
          </section>

          <section className="rounded-[2rem] bg-[var(--panel)] p-4 shadow-lg">
            <CountryCityPicker lang={lang} t={t} cityKey={cityKey} onPick={setCityKey} />
            <label htmlFor="smart-name" className="mt-4 block font-black text-[var(--dim)]">
              👤 {t.yourNameOptional}
            </label>
            <input
              id="smart-name"
              value={name}
              {...FIELDS.findMatch.name}
              onChange={(e) => {
                setName(e.target.value);
                saveSetting("player_name", e.target.value);
              }}
              placeholder={t.yourName}
              autoComplete="nickname"
              className="mt-2 min-h-13 w-full rounded-2xl bg-[var(--bg-deep)] px-4 py-3 text-lg font-bold text-[var(--text)] outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
            <p className="mt-3 text-sm font-bold leading-relaxed text-[var(--dim)]">{t.sameCityNote}</p>
          </section>

          {dailyDoneScore !== null && (
            <section className="flex items-center justify-between rounded-3xl bg-[var(--panel)] px-5 py-3.5">
              <span className="font-black text-[var(--dim)]">✅ {t.playedToday}</span>
              <span className="font-display text-3xl font-black" style={{ color: ACCENT }}>
                {dailyDoneScore}
                <span className="text-base text-[var(--dim)]"> {t.points}</span>
              </span>
            </section>
          )}

          <button
            type="button"
            onClick={() => void startSearch("public")}
            className="font-display min-h-16 rounded-full text-2xl font-black text-[#2a1e00] shadow-[0_14px_30px_rgba(255,154,60,0.35)] transition-transform active:scale-[0.98]"
            style={{ background: "linear-gradient(135deg,#ffc93c,#ff8a3c)" }}
          >
            ⚔️ {t.findOpponent}
            {mode === "daily" ? ` · ${t.daily}` : ""}
          </button>
          <div className="-mt-1 grid grid-cols-1 gap-2">
            <button
              type="button"
              onClick={() => openChallenge()}
              aria-haspopup="dialog"
              className="font-display min-h-14 rounded-full bg-[var(--surface)] px-4 text-xl font-black text-[var(--surface-ink)] transition-transform active:scale-[0.98]"
            >
              👥 {t.challengeFriend}
            </button>
            <p className="text-center text-sm font-bold text-[var(--dim)]">{t.challengeHint}</p>
          </div>

          <CityLeaderboard lang={lang} t={t} cityKey={cityKey} today={today} />
        </>
      )}

      {phase === "searching" && !challengeWaiting && (
        <>
          <section className="rounded-[2rem] bg-[var(--panel)] p-6 text-center shadow-lg">
            <div className="relative mx-auto h-28 w-28" aria-hidden>
              <span className="radar-ring" />
              <span className="radar-ring" style={{ animationDelay: "0.7s" }} />
              <span className="radar-ring" style={{ animationDelay: "1.4s" }} />
              <span className="absolute inset-0 m-auto flex h-16 w-16 items-center justify-center rounded-full bg-[var(--bg-deep)] text-4xl">
                {searchError && !match ? "📡" : "🔎"}
              </span>
            </div>
            <h2 className="font-display mt-4 text-3xl font-black leading-tight" role="status" aria-live="polite">
              {searchError && !match
                ? t.connectingServer
                : searchKind === "challenge"
                  ? t.waitingFriend
                  : t.searching}
            </h2>
            <p className="mx-auto mt-2 max-w-md leading-relaxed text-[var(--dim)]">
              {searchError
                ? match
                  ? t.reconnecting
                  : t.connectingHint
                : searchKind === "challenge"
                  ? t.challengeHint
                  : t.searchingHint}
            </p>

            {match && match.questions.length !== 5 && (
              <p className="mt-2 font-bold text-[var(--dim)]">✨ {t.preparingQuestions}</p>
            )}
            {match && match.questions.length === 5 && (
              <p className="mt-2 font-bold text-[var(--dim)]">
                {match.questionsSource === "ai" ? `✨ ${t.aiQuestions}` : `🔀 ${t.freshQuestions}`}
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2 font-black">
              <span className="rounded-full bg-[var(--bg-deep)] px-4 py-2">
                📍 {cityDisplay(cityKey, lang)}
                {name.trim() ? ` · ${name.trim()}` : ""}
              </span>
              <span
                className="font-display rounded-full px-4 py-2 text-lg text-[#2a1e00]"
                style={{ background: ACCENT }}
                dir="ltr"
                aria-label={`${searchSecs} ${t.secondsShort}`}
              >
                {searchSecs}
                {t.secondsShort}
              </span>
              {match && !searchError && (
                <span className="flex items-center gap-1.5 rounded-full bg-[var(--bg-deep)] px-4 py-2 text-[#2ee59d]">
                  <span className="live-dot h-2.5 w-2.5 shrink-0 rounded-full bg-[#2ee59d]" aria-hidden />
                  {t.youAreVisible}
                </span>
              )}
            </div>

            {match && (
              <div className="mx-auto mt-4 grid max-w-md grid-cols-3 gap-2 text-sm font-black">
                <div className="rounded-2xl bg-[var(--bg-deep)] px-2 py-2.5">
                  <div className="font-display text-2xl" style={{ color: ACCENT }}>
                    {match.playersOnline}
                  </div>
                  <div className="leading-tight text-[var(--dim)]">{t.playersOnlineNow}</div>
                </div>
                <div className="rounded-2xl bg-[var(--bg-deep)] px-2 py-2.5">
                  <div className="font-display text-2xl" style={{ color: ACCENT }}>
                    {match.searchingCount}
                  </div>
                  <div className="leading-tight text-[var(--dim)]">{t.searchingNow}</div>
                </div>
                <div className="rounded-2xl bg-[var(--bg-deep)] px-2 py-2.5">
                  <div className="font-display text-2xl" style={{ color: ACCENT }}>
                    {match.queuePosition > 0 ? `#${match.queuePosition}` : "—"}
                  </div>
                  <div className="leading-tight text-[var(--dim)]">{t.queuePosition}</div>
                </div>
              </div>
            )}
          </section>

          {match?.code && (
            <section className="rounded-[2rem] bg-gradient-to-br from-[#ffc93c] to-[#ff8a3c] p-5 text-center text-[#2a1e00] shadow-lg">
              <p className="font-black">
                {searchKind === "challenge" ? t.yourChallengeCode : t.inviteWhileSearching}
              </p>
              <div
                className="font-display mt-1 text-5xl font-black tracking-[0.22em]"
                dir="ltr"
                aria-label={`${t.yourChallengeCode}: ${match.code.split("").join(" ")}`}
              >
                {match.code}
              </div>
              <p className="mt-2 font-bold">{t.codeHint}</p>
            </section>
          )}
          {match?.code && <ShareButtons t={t} text={challengeShareText} label={t.shareInvite} />}

          {showTraining && (
            <section className="rounded-[2rem] bg-[var(--panel)] p-4 text-center shadow-lg">
              <p className="font-black">{searchError ? t.matchError : t.trainingNote}</p>
              <p className="mt-1 text-sm font-bold text-[var(--dim)]">{t.trainingKeepsCity}</p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => setTrainingDismissedAt(Date.now())}
                  className="font-display min-h-13 flex-1 rounded-full px-3 py-3 text-lg font-black text-[#2a1e00] transition-transform active:scale-[0.98]"
                  style={{ background: ACCENT }}
                >
                  🔎 {t.keepWaiting}
                </button>
                <button
                  type="button"
                  onClick={() => void startTraining()}
                  className="font-display min-h-13 flex-1 rounded-full bg-[var(--surface)] px-3 py-3 text-lg font-black text-[var(--surface-ink)] transition-transform active:scale-[0.98]"
                >
                  🤖 {t.playTraining}
                </button>
              </div>
            </section>
          )}

          <button
            type="button"
            onClick={cancelSearch}
            className="font-display min-h-13 rounded-full bg-[var(--panel)] px-3 py-3 text-lg font-black transition-transform active:scale-[0.98]"
          >
            {t.cancelSearch}
          </button>
        </>
      )}

      {phase === "live" && elapsed < 0 && (
        <section className="rounded-[2rem] bg-[var(--panel)] p-6 text-center shadow-lg">
          <div className="text-6xl" aria-hidden>⚔️</div>
          <h2 className="font-display mt-3 text-3xl font-black">{t.opponentFound}</h2>
          <div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <div className="rounded-3xl bg-[var(--bg-deep)] px-3 py-4">
              <div className="text-3xl" aria-hidden>📍</div>
              <div className="font-display mt-1 truncate text-2xl font-black" style={{ color: ACCENT }}>
                {cityDisplay(cityKey, lang)}
              </div>
              <div className="truncate text-sm font-bold text-[var(--dim)]">
                {name.trim() || t.yourCity}
              </div>
            </div>
            <div className="font-display rounded-full bg-[#ff5a5f] px-3.5 py-2 text-lg font-black text-white">
              {t.vs}
            </div>
            <div className="rounded-3xl bg-[var(--bg-deep)] px-3 py-4">
              <div className="text-3xl" aria-hidden>📍</div>
              <div className="font-display mt-1 truncate text-2xl font-black text-[#ff8fab]">
                {cityDisplay(oppCity, lang)}
              </div>
              <div className="truncate text-sm font-bold text-[var(--dim)]">{oppLabel}</div>
            </div>
          </div>
          {questions.length === 5 ? (
            <>
              <div
                className="font-display score-in mt-5 text-8xl font-black leading-none"
                style={{ color: ACCENT }}
                aria-live="polite"
                aria-label={`${t.getReady} ${Math.max(1, Math.ceil(-elapsed / 1000))}`}
              >
                {Math.max(1, Math.ceil(-elapsed / 1000))}
              </div>
              <p className="mt-2 font-black text-[var(--dim)]">{t.getReady}</p>
              <p className="mt-1 font-bold text-[var(--dim)]">
                {questionsSource === "ai" ? `✨ ${t.aiQuestions}` : `🔀 ${t.freshQuestions}`}
              </p>
            </>
          ) : (
            <>
              <div className="mt-5 text-6xl" aria-hidden>✨</div>
              <p className="mt-2 font-black text-[var(--dim)]" role="status" aria-live="polite">
                {t.preparingQuestions}
              </p>
            </>
          )}
        </section>
      )}

      {phase === "preparing" && (
        <section className="rounded-[2rem] bg-[var(--panel)] p-6 text-center shadow-lg">
          <div className="text-6xl" aria-hidden>✨</div>
          <p className="font-display mt-3 text-2xl font-black" role="status" aria-live="polite">
            {t.preparingQuestions}
          </p>
          <button
            type="button"
            onClick={() => setPhase("setup")}
            className="font-display mt-5 min-h-13 rounded-full bg-[var(--bg-deep)] px-6 py-3 text-lg font-black transition-transform active:scale-[0.98]"
          >
            {t.cancelSearch}
          </button>
        </section>
      )}

      {phase === "live" && elapsed >= 0 && elapsed < TOTAL_MS && liveQuestion && (
        <>
          {raceBars}
          <div className="flex items-center justify-between gap-2 font-bold text-[var(--dim)]">
            <span className="flex items-center gap-2">
              {t.question} {liveIndex + 1} {t.of} 5
              <span className="flex gap-1" aria-hidden>
                {[0, 1, 2, 3, 4].map((i) => (
                  <span
                    key={i}
                    className="h-2.5 w-2.5 rounded-full"
                    style={{
                      background:
                        i < liveIndex
                          ? (match?.myAnswers[i] ?? 0) > 0
                            ? "#00b8a9"
                            : "#ff5a5f"
                          : i === liveIndex
                            ? ACCENT
                            : "var(--border)",
                    }}
                  />
                ))}
              </span>
            </span>
            <span
              className="font-display text-2xl font-black"
              style={{ color: liveTimeLeft <= 3 && answering ? "#ff5a5f" : "var(--text)" }}
              dir="ltr"
              aria-label={`${Math.ceil(liveTimeLeft)} ${t.secondsShort}`}
            >
              {answering ? `${Math.ceil(liveTimeLeft)}${t.secondsShort}` : "⏱"}
            </span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-[var(--panel)]" aria-hidden>
            <div
              className="h-full rounded-full transition-[width] duration-100 ease-linear"
              style={{
                width: `${answering ? (liveTimeLeft / TIME_PER_Q) * 100 : 0}%`,
                background: liveTimeLeft <= 3 ? "#ff5a5f" : ACCENT,
              }}
            />
          </div>
          {questionChips(liveQuestion, questionsSource)}
          <section className="rounded-[2rem] bg-[var(--surface)] p-6 text-center text-[var(--surface-ink)]">
            <h2 className="font-display text-2xl font-black leading-snug">
              {lang === "ar" ? liveQuestion.ar : liveQuestion.en}
            </h2>
          </section>
          {optionsGrid(
            liveQuestion,
            liveOptions,
            pickedByQ[liveIndex] ?? null,
            !answering || pickedByQ[liveIndex] !== undefined,
            !answering || pickedByQ[liveIndex] !== undefined,
            answerLive,
          )}
          <p className="text-center text-lg font-black" role="status">
            {pickedByQ[liveIndex] !== undefined ? (
              <>
                {(gainByQ[liveIndex] ?? 0) > 0 ? `${t.correct} +${gainByQ[liveIndex]}` : t.wrong}
                <span className="text-[var(--dim)]">
                  {" · "}
                  {cityDisplay(oppCity, lang)}:{" "}
                  {match?.opponentAnswers[liveIndex] !== null && match?.opponentAnswers[liveIndex] !== undefined
                    ? `+${match.opponentAnswers[liveIndex]}`
                    : t.waitingOpponentAnswer}
                </span>
              </>
            ) : !answering ? (
              <>
                {t.timeUp}
                <span className="text-[var(--dim)]">
                  {" · "}
                  {cityDisplay(oppCity, lang)}:{" "}
                  {match?.opponentAnswers[liveIndex] !== null && match?.opponentAnswers[liveIndex] !== undefined
                    ? `+${match.opponentAnswers[liveIndex]}`
                    : t.waitingOpponentAnswer}
                </span>
              </>
            ) : match?.opponentAnswers[liveIndex] !== null &&
              match?.opponentAnswers[liveIndex] !== undefined ? (
              <span className="text-[var(--dim)]">⚡ {t.opponentAnswered}</span>
            ) : (
              <span className="text-[var(--dim)]">{t.waitingOpponentAnswer}</span>
            )}
          </p>
        </>
      )}

      {(phase === "botPlaying" || phase === "botReveal") && botQuestion && (
        <>
          {raceBars}
          <div className="flex items-center justify-between gap-2 font-bold text-[var(--dim)]">
            <span className="flex items-center gap-2">
              {t.question} {botIndex + 1} {t.of} 5
              <span className="flex gap-1" aria-hidden>
                {[0, 1, 2, 3, 4].map((i) => (
                  <span
                    key={i}
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ background: i <= botIndex ? ACCENT : "var(--border)" }}
                  />
                ))}
              </span>
            </span>
            <span
              className="font-display text-2xl font-black"
              style={{ color: timeLeft <= 3 && phase === "botPlaying" ? "#ff5a5f" : "var(--text)" }}
              dir="ltr"
              aria-label={`${Math.ceil(timeLeft)} ${t.secondsShort}`}
            >
              {Math.ceil(timeLeft)}{t.secondsShort}
            </span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-[var(--panel)]" aria-hidden>
            <div
              className="h-full rounded-full transition-[width] duration-100 ease-linear"
              style={{
                width: `${(timeLeft / TIME_PER_Q) * 100}%`,
                background: timeLeft <= 3 ? "#ff5a5f" : ACCENT,
              }}
            />
          </div>
          {questionChips(botQuestion, botSource)}
          <section className="rounded-[2rem] bg-[var(--surface)] p-6 text-center text-[var(--surface-ink)]">
            <h2 className="font-display text-2xl font-black leading-snug">
              {lang === "ar" ? botQuestion.ar : botQuestion.en}
            </h2>
          </section>
          {optionsGrid(botQuestion, botOptions, botPicked, phase === "botReveal", phase !== "botPlaying", (i) => {
            setBotPicked(i);
            settleBot(i, timeLeft);
          })}
          {phase === "botReveal" && (
            <>
              <p className="text-center text-lg font-black" role="status">
                {lastGain.timedOut
                  ? t.timeUp
                  : lastGain.mine > 0
                    ? `${t.correct} +${lastGain.mine}`
                    : t.wrong}
                <span className="text-[var(--dim)]">
                  {" · "}
                  {cityDisplay(opponentKey, lang)} {t.opponentBot}:{" "}
                  {lastGain.bot > 0 ? `+${lastGain.bot}` : "0"}
                </span>
              </p>
              <button
                type="button"
                onClick={nextBot}
                className="font-display min-h-14 rounded-full text-xl font-black text-[#2a1e00]"
                style={{ background: ACCENT }}
              >
                {botIndex >= 4 ? t.finish : t.next}
              </button>
            </>
          )}
        </>
      )}

      {phase === "result" && (
        <>
          <div className="score-in text-center">
            <div className="text-6xl" aria-hidden>{won ? "🏆" : drew ? "🤝" : "💪"}</div>
            <h2 className="font-display mt-2 text-3xl font-black">
              {won ? t.youWon : drew ? t.drawGame : t.youLost}
            </h2>
            <p className="font-display mt-1 text-2xl font-extrabold text-[var(--dim)]">
              {cityDisplay(cityKey, lang)} {displayMy} — {displayOpp} {cityDisplay(oppCity, lang)}
            </p>
            <p className="mt-1 font-bold text-[var(--dim)]">
              ✓ {myCorrect} {t.correctAnswers} · {oppLabel}
            </p>
            {submitted && (
              <p className="mt-2 font-bold text-[var(--teal)]">
                +{displayMy} {t.points} · {t.addedToCity}
              </p>
            )}
          </div>
          {raceBars}
          <ShareButtons t={t} text={shareText} />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void startSearch("public", "free")}
              className="font-display min-h-13 flex-1 rounded-full px-3 py-3 text-lg font-black text-[#2a1e00]"
              style={{ background: ACCENT }}
            >
              ⚔️ {t.rematch}
            </button>
            <button
              type="button"
              onClick={handleBack}
              className="font-display min-h-13 flex-1 rounded-full bg-[var(--panel)] px-3 py-3 text-lg font-black"
            >
              {t.back}
            </button>
          </div>
          <button
            type="button"
            onClick={() => openChallenge("free")}
            aria-haspopup="dialog"
            className="font-display min-h-13 rounded-full bg-[var(--surface)] px-3 py-3 text-lg font-black text-[var(--surface-ink)] transition-transform active:scale-[0.98]"
          >
            👥 {t.challengeFriend}
          </button>
          {mode === "daily" && <p className="text-center text-sm text-[var(--dim)]">{t.newDayTomorrow}</p>}
          <CityLeaderboard lang={lang} t={t} cityKey={cityKey} today={today} />
        </>
      )}

      {challengeOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 pb-safe sm:items-center"
          onClick={() => {
            if (!challengeWaiting) setChallengeOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t.challengeFriend}
            className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-[2rem] bg-[var(--panel)] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-2xl font-black">👥 {t.challengeFriend}</h2>
              {!challengeWaiting && (
                <button
                  type="button"
                  onClick={() => setChallengeOpen(false)}
                  aria-label={t.closePanel}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--bg-deep)] text-xl font-black active:scale-95"
                >
                  <span aria-hidden>✕</span>
                </button>
              )}
            </div>

            {challengeWaiting ? (
              <div className="mt-4 flex flex-col gap-4">
                <div className="text-center">
                  <div className="relative mx-auto h-20 w-20" aria-hidden>
                    <span className="radar-ring" />
                    <span className="radar-ring" style={{ animationDelay: "0.7s" }} />
                    <span className="absolute inset-0 m-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--bg-deep)] text-3xl">
                      {searchError && !match ? "📡" : "👥"}
                    </span>
                  </div>
                  <h3 className="font-display mt-3 text-2xl font-black leading-tight" role="status" aria-live="polite">
                    {searchError && !match ? t.connectingServer : t.waitingFriend}
                  </h3>
                  <p className="mt-1 font-bold leading-relaxed text-[var(--dim)]">
                    {searchError
                      ? match
                        ? t.reconnecting
                        : t.connectingHint
                      : t.codeHint}
                  </p>
                  {joinError && (
                    <p className="mt-2 font-black text-[#ff8fab]" role="alert">{joinError}</p>
                  )}
                </div>

                {match?.code ? (
                  <section className="rounded-[1.6rem] bg-gradient-to-br from-[#ffc93c] to-[#ff8a3c] p-4 text-center text-[#2a1e00]">
                    <p className="font-black">{t.yourChallengeCode}</p>
                    <div
                      className="font-display mt-1 text-5xl font-black tracking-[0.22em]"
                      dir="ltr"
                      aria-label={`${t.yourChallengeCode}: ${match.code.split("").join(" ")}`}
                    >
                      {match.code}
                    </div>
                  </section>
                ) : (
                  <p className="text-center font-bold text-[var(--dim)]">✨ {t.preparingQuestions}</p>
                )}

                {match?.code && (
                  <ShareButtons t={t} text={challengeShareText} label={t.shareInvite} />
                )}

                <div className="flex flex-wrap items-center justify-center gap-2 font-black">
                  <span className="rounded-full bg-[var(--bg-deep)] px-4 py-2">
                    📍 {cityDisplay(cityKey, lang)}
                    {name.trim() ? ` · ${name.trim()}` : ""}
                  </span>
                  <span
                    className="font-display rounded-full px-4 py-2 text-lg text-[#2a1e00]"
                    style={{ background: ACCENT }}
                    dir="ltr"
                    aria-label={`${searchSecs} ${t.secondsShort}`}
                  >
                    {searchSecs}
                    {t.secondsShort}
                  </span>
                  {match && !searchError && (
                    <span className="flex items-center gap-1.5 rounded-full bg-[var(--bg-deep)] px-4 py-2 text-[#2ee59d]">
                      <span className="live-dot h-2.5 w-2.5 shrink-0 rounded-full bg-[#2ee59d]" aria-hidden />
                      {t.youAreVisible}
                    </span>
                  )}
                </div>

                {showTraining && (
                  <section className="rounded-[1.6rem] bg-[var(--bg-deep)] p-4 text-center">
                    <p className="font-black">{searchError ? t.matchError : t.trainingNote}</p>
                    <p className="mt-1 text-sm font-bold text-[var(--dim)]">{t.trainingKeepsCity}</p>
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        onClick={() => setTrainingDismissedAt(Date.now())}
                        className="font-display min-h-13 flex-1 rounded-full px-3 py-3 text-lg font-black text-[#2a1e00] transition-transform active:scale-[0.98]"
                        style={{ background: ACCENT }}
                      >
                        🔎 {t.keepWaiting}
                      </button>
                      <button
                        type="button"
                        onClick={() => void startTraining()}
                        className="font-display min-h-13 flex-1 rounded-full bg-[var(--surface)] px-3 py-3 text-lg font-black text-[var(--surface-ink)] transition-transform active:scale-[0.98]"
                      >
                        🤖 {t.playTraining}
                      </button>
                    </div>
                  </section>
                )}

                <button
                  type="button"
                  onClick={cancelSearch}
                  className="font-display min-h-13 rounded-full bg-[var(--bg-deep)] px-3 py-3 text-lg font-black transition-transform active:scale-[0.98]"
                >
                  {t.cancelSearch}
                </button>
              </div>
            ) : (
              <div className="mt-4 flex flex-col gap-4">
                <section>
                  <button
                    type="button"
                    onClick={() => void startSearch("challenge", challengeMode)}
                    className="font-display min-h-16 w-full rounded-full text-2xl font-black text-[#2a1e00] shadow-[0_14px_30px_rgba(255,154,60,0.35)] transition-transform active:scale-[0.98]"
                    style={{ background: "linear-gradient(135deg,#ffc93c,#ff8a3c)" }}
                  >
                    🏠 {t.createRoom}
                  </button>
                  <p className="mt-2 text-center text-sm font-bold leading-relaxed text-[var(--dim)]">
                    {t.createRoomHint}
                  </p>
                </section>

                <div className="flex items-center gap-3" aria-hidden>
                  <span className="h-px flex-1 bg-[var(--border)]" />
                  <span className="font-display font-black text-[var(--dim)]">
                    {lang === "ar" ? "أو" : "or"}
                  </span>
                  <span className="h-px flex-1 bg-[var(--border)]" />
                </div>

                <section
                  className="rounded-[1.6rem] bg-[var(--bg-deep)] p-4"
                  style={initialCode ? { boxShadow: "inset 0 0 0 2px var(--accent)" } : undefined}
                >
                  <label htmlFor="challenge-code" className="font-display text-lg font-black">
                    🎟️ {t.enterCode}
                  </label>
                  <div className="mt-3 flex gap-2">
                    <input
                      id="challenge-code"
                      value={codeInput}
                      {...FIELDS.joinChallenge.code}
                      onChange={(e) =>
                        setCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void joinByCode();
                      }}
                      placeholder="ABC123"
                      dir="ltr"
                      autoCapitalize="characters"
                      autoComplete="off"
                      className="font-display min-h-13 min-w-0 flex-1 rounded-2xl bg-[var(--panel)] px-4 py-3 text-center text-xl font-black tracking-[0.3em] text-[var(--text)] outline-none focus:ring-2 focus:ring-[var(--accent)]"
                    />
                    <button
                      type="button"
                      onClick={() => void joinByCode()}
                      disabled={codeInput.trim().length < 4 || joining}
                      className="font-display min-h-13 shrink-0 rounded-full px-5 text-lg font-black text-[#2a1e00] transition-transform active:scale-95 disabled:opacity-40"
                      style={{ background: ACCENT }}
                    >
                      {t.joinChallenge}
                    </button>
                  </div>
                  {joinError && (
                    <p className="mt-2 text-center font-black text-[#ff8fab]" role="alert">{joinError}</p>
                  )}
                </section>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

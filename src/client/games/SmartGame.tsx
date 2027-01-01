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
import { Confetti, GameHeader, ShareButtons } from "../components";
import { CITIES, cityDisplay } from "./ColorGame";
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

interface Question {
  ar: string;
  en: string;
  optionsAr: string[];
  optionsEn: string[];
  correct: number;
}

const q = (
  ar: string,
  en: string,
  optionsAr: string[],
  optionsEn: string[],
  correct: number,
): Question => ({ ar, en, optionsAr, optionsEn, correct });

const QUESTIONS: Question[] = [
  q("ما عاصمة اليابان؟", "What is the capital of Japan?", ["طوكيو", "كيوتو", "أوساكا", "ناغويا"], ["Tokyo", "Kyoto", "Osaka", "Nagoya"], 0),
  q("ما الرمز الكيميائي للماء؟", "What is the chemical formula of water?", ["CO2", "H2O", "O2", "NaCl"], ["CO2", "H2O", "O2", "NaCl"], 1),
  q("ما أكبر كوكب في المجموعة الشمسية؟", "What is the largest planet in the solar system?", ["زحل", "المريخ", "المشتري", "نبتون"], ["Saturn", "Mars", "Jupiter", "Neptune"], 2),
  q("كم عدد قارات العالم؟", "How many continents are there?", ["٥", "٦", "٧", "٨"], ["5", "6", "7", "8"], 2),
  q("ما الكوكب الملقب بالكوكب الأحمر؟", "Which planet is called the Red Planet?", ["الزهرة", "المريخ", "عطارد", "زحل"], ["Venus", "Mars", "Mercury", "Saturn"], 1),
  q("ما أسرع حيوان بري؟", "What is the fastest land animal?", ["الأسد", "الحصان", "الفهد", "الغزال"], ["Lion", "Horse", "Cheetah", "Gazelle"], 2),
  q("ما عملة بريطانيا؟", "What is the currency of the UK?", ["اليورو", "الدولار", "الجنيه الإسترليني", "الفرنك"], ["Euro", "Dollar", "Pound sterling", "Franc"], 2),
  q("ما الجذر التربيعي للعدد ١٤٤؟", "What is the square root of 144?", ["١١", "١٢", "١٤", "١٦"], ["11", "12", "14", "16"], 1),
  q("ما أكبر محيط في العالم؟", "What is the largest ocean on Earth?", ["الأطلسي", "الهندي", "المتجمد الشمالي", "الهادئ"], ["Atlantic", "Indian", "Arctic", "Pacific"], 3),
  q("ما الرمز الكيميائي للذهب؟", "What is the chemical symbol for gold?", ["Ag", "Au", "Fe", "Pb"], ["Ag", "Au", "Fe", "Pb"], 1),
  q("كم عدد أضلاع الشكل السداسي؟", "How many sides does a hexagon have?", ["٥", "٦", "٧", "٨"], ["5", "6", "7", "8"], 1),
  q("ما عاصمة أستراليا؟", "What is the capital of Australia?", ["سيدني", "ملبورن", "كانبرا", "بيرث"], ["Sydney", "Melbourne", "Canberra", "Perth"], 2),
  q("من أول إنسان مشى على القمر؟", "Who was the first person to walk on the Moon?", ["يوري غاغارين", "نيل أرمسترونغ", "باز ألدرين", "مايكل كولينز"], ["Yuri Gagarin", "Neil Armstrong", "Buzz Aldrin", "Michael Collins"], 1),
  q("ما الغاز الذي تمتصه النباتات من الهواء؟", "Which gas do plants absorb from the air?", ["الأكسجين", "النيتروجين", "ثاني أكسيد الكربون", "الهيدروجين"], ["Oxygen", "Nitrogen", "Carbon dioxide", "Hydrogen"], 2),
  q("كم يساوي ١٥٪ من ٢٠٠؟", "What is 15% of 200?", ["٢٠", "٢٥", "٣٠", "٣٥"], ["20", "25", "30", "35"], 2),
  q("ما أكبر حيوان ثديي في العالم؟", "What is the largest mammal in the world?", ["الفيل", "الحوت الأزرق", "الزرافة", "فرس النهر"], ["Elephant", "Blue whale", "Giraffe", "Hippo"], 1),
  q("ما اللغة الرسمية في البرازيل؟", "What is the official language of Brazil?", ["الإسبانية", "البرتغالية", "الفرنسية", "الإنجليزية"], ["Spanish", "Portuguese", "French", "English"], 1),
  q("عند أي درجة يغلي الماء؟", "At what temperature does water boil?", ["٩٠°", "١٠٠°", "١١٠°", "١٢٠°"], ["90°C", "100°C", "110°C", "120°C"], 1),
  q("كم دقيقة في ساعتين ونصف؟", "How many minutes are in 2.5 hours?", ["١٢٠", "١٤٠", "١٥٠", "١٦٠"], ["120", "140", "150", "160"], 2),
  q("ما عاصمة كندا؟", "What is the capital of Canada?", ["تورونتو", "فانكوفر", "أوتاوا", "مونتريال"], ["Toronto", "Vancouver", "Ottawa", "Montreal"], 2),
  q("ما العضو الذي يضخ الدم في الجسم؟", "Which organ pumps blood around the body?", ["الكبد", "القلب", "الرئة", "الكلى"], ["Liver", "Heart", "Lung", "Kidney"], 1),
  q("ما أصغر عدد أولي؟", "What is the smallest prime number?", ["١", "٢", "٣", "٥"], ["1", "2", "3", "5"], 1),
  q("ما أكبر صحراء حارة في العالم؟", "What is the largest hot desert in the world?", ["الربع الخالي", "الصحراء الكبرى", "غوبي", "كالاهاري"], ["Empty Quarter", "Sahara", "Gobi", "Kalahari"], 1),
  q("بماذا نقيس درجة الحرارة؟", "What do we measure temperature with?", ["البارومتر", "الترمومتر", "المسطرة", "الميزان"], ["Barometer", "Thermometer", "Ruler", "Scale"], 1),
  q("ما عملة اليابان؟", "What is the currency of Japan?", ["الوون", "اليوان", "الين", "الروبية"], ["Won", "Yuan", "Yen", "Rupee"], 2),
  q("كم لاعباً في فريق كرة القدم داخل الملعب؟", "How many players does a football team field?", ["٩", "١٠", "١١", "١٢"], ["9", "10", "11", "12"], 2),
  q("ماذا ينتج عن خلط الأزرق والأصفر؟", "What color do blue and yellow make?", ["بنفسجي", "أخضر", "برتقالي", "بني"], ["Purple", "Green", "Orange", "Brown"], 1),
  q("ما أقرب نجم إلى الأرض؟", "What is the closest star to Earth?", ["الشمس", "القمر", "نجم الشمال", "سيريوس"], ["The Sun", "The Moon", "North Star", "Sirius"], 0),
];

type Phase = "setup" | "searching" | "live" | "botPlaying" | "botReveal" | "result";
type Mode = "daily" | "free";
type MatchState = ApiResponse<typeof api, "matchState">;
type CityRow = ApiResponse<typeof api, "cityLeaderboard">["rows"][number];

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

export function CityLeaderboard({
  lang,
  t,
  cityKey,
  today,
}: {
  lang: Lang;
  t: Strings;
  cityKey: string;
  today: string;
}) {
  const [scope, setScope] = useState<"daily" | "all">("daily");
  const board = useQuery({
    queryKey: ["city-leaderboard", scope, today],
    queryFn: () => api.cityLeaderboard({ scope, dateKey: today, limit: 20 }),
    retry: false,
    refetchInterval: 10_000,
    refetchIntervalInBackground: true,
  });
  const rows: CityRow[] = board.data?.rows ?? [];
  const leader = rows[0];
  return (
    <section className="rounded-3xl bg-[var(--panel)] p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-display text-lg font-extrabold">{t.cityBoard}</h2>
        <div className="flex rounded-full bg-[var(--bg-deep)] p-1" role="tablist" aria-label={t.cityBoard}>
          {(["daily", "all"] as const).map((s) => (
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
  const tokenRef = useRef<string>("");
  if (!tokenRef.current) tokenRef.current = playerToken();

  const [phase, setPhase] = useState<Phase>("setup");
  const [mode, setMode] = useState<Mode>(dailyDoneScore === null ? "daily" : "free");
  const [cityKey, setCityKey] = useState<string>(() => loadSetting("city") ?? "jeddah");
  const [name, setName] = useState<string>(() => loadSetting("player_name") ?? "");
  const [codeInput, setCodeInput] = useState<string>(initialCode ?? "");
  const [joinError, setJoinError] = useState<string | null>(null);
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
  const [opponentType, setOpponentType] = useState<"real" | "training">("real");
  const botPlanRef = useRef<{ correct: boolean; points: number }[]>([]);
  const timerRef = useRef<number | null>(null);

  const applyMatch = (m: MatchState) => {
    offsetRef.current = m.serverNow - Date.now();
    setSearchStartServer((prev) => prev ?? m.serverNow);
    setMatch(m);
    if (m.status === "playing" || m.status === "done") {
      setPhase((p) => (p === "result" ? p : "live"));
    }
  };

  const joinArgs = (modeOverride?: Mode) => ({
    token: tokenRef.current,
    city: cityKey,
    name: name.trim() ? name.trim() : undefined,
    mode: modeOverride ?? mode,
    dateKey: today,
  });

  const startSearch = async (kind: "public" | "challenge", modeOverride?: Mode) => {
    if (modeOverride) setMode(modeOverride);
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
    setSubmitted(false);
    setOpponentType("real");
    setPhase("searching");
    try {
      const m =
        kind === "public"
          ? await api.findMatch(joinArgs(modeOverride))
          : await api.createChallenge(joinArgs(modeOverride));
      applyMatch(m);
      if (m.status === "waiting") setPhase("searching");
    } catch {
      setSearchError(true);
    }
  };

  const joinByCode = async () => {
    const code = codeInput.trim().toUpperCase();
    if (code.length < 4) return;
    setJoinError(null);
    setSearchError(false);
    setSearchKind("challenge");
    setSearchStartedAt(Date.now());
    setSearchStartServer(null);
    setPickedByQ({});
    setGainByQ({});
    submittedQRef.current = new Set();
    recordedRef.current = false;
    setOpponentType("real");
    try {
      const m = await api.joinChallenge({ ...joinArgs(), code });
      if (m.error === "not_found") setJoinError(t.codeNotFound);
      else if (m.error === "full") setJoinError(t.codeFull);
      else if (m.error === "own") {
        setJoinError(t.codeOwn);
        applyMatch(m);
        setPhase("searching");
      } else {
        applyMatch(m);
      }
    } catch {
      setSearchError(true);
      setPhase("searching");
    }
  };

  const cancelSearch = () => {
    if (match?.matchId && match.status === "waiting") {
      void api.cancelMatch({ matchId: match.matchId, token: tokenRef.current }).catch(() => {});
    }
    setMatch(null);
    setPhase("setup");
  };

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
      setMatch(matchQuery.data);
      if (matchQuery.data.status === "playing") {
        setPhase((p) => (p === "searching" ? "live" : p));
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
  const questions = useMemo(
    () => (match?.seed ? seededShuffle(QUESTIONS, match.seed).slice(0, 5) : []),
    [match?.seed],
  );

  const submitBattle = useMutation({
    mutationFn: (args: { points: number; won: boolean; correct: number }) =>
      api.submitCityBattle({
        city: cityKey,
        points: args.points,
        won: args.won,
        correct: args.correct,
        token: tokenRef.current,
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
  const startTraining = () => {
    if (match?.matchId && match.status === "waiting") {
      void api.cancelMatch({ matchId: match.matchId, token: tokenRef.current }).catch(() => {});
    }
    setMatch(null);
    setOpponentType("training");
    recordedRef.current = false;
    const seed = mode === "daily" ? `smart:${today}` : `smart-free:${Date.now()}`;
    const rand = rng(seed + ":bot");
    const skill = 0.5 + rand() * 0.35;
    botPlanRef.current = Array.from({ length: 5 }, () => {
      const correct = rand() < skill;
      return { correct, points: correct ? 100 + Math.round(rand() * 50) : 0 };
    });
    const opponents = CITIES.filter((c) => c.id !== cityKey);
    const opp = opponents[Math.floor(rand() * opponents.length)];
    setOpponentKey(opp ? opp.id : "riyadh");
    setBotQuestions(seededShuffle(QUESTIONS, seed).slice(0, 5));
    setBotIndex(0);
    setBotPicked(null);
    setMyScore(0);
    setOppScore(0);
    setMyCorrect(0);
    setSubmitted(false);
    setTimeLeft(TIME_PER_Q);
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
    searchError ||
    (searchSecs >= TRAINING_AFTER_S && nowTick - trainingDismissedAt > TRAINING_AFTER_S * 1000);
  const opponentLeft =
    isReal &&
    phase === "live" &&
    (match?.opponentLastSeen ?? 0) > 0 &&
    serverNow - (match?.opponentLastSeen ?? 0) > 15_000;

  const shareText =
    lang === "ar"
      ? `🏆 أذكى مدينة\n${cityDisplay(cityKey, lang)} ${displayMy} — ${displayOpp} ${cityDisplay(oppCity, lang)}\n${won ? "فزت ورفعت نقاط مدينتي!" : "مباراة قوية!"} تقدر تدافع عن مدينتك؟ من «مدينتك أذكى؟» — يوميات مبرمج`
      : `🏆 Smartest City\n${cityDisplay(cityKey, lang)} ${displayMy} — ${displayOpp} ${cityDisplay(oppCity, lang)}\n${won ? "I won and lifted my city!" : "A tough battle!"} Can you defend your city? From «Is Your City Smarter?» by Programmer's Diary`;

  const challengeShareText =
    lang === "ar"
      ? `⚔️ أتحداك في «أذكى مدينة»!\nافتح اللعبة وادخل رمز التحدي: ${match?.code ?? ""}\nأنا ألعب باسم ${cityDisplay(cityKey, lang)} — من أذكى؟ من «مدينتك أذكى؟» — يوميات مبرمج`
      : `⚔️ I challenge you in Smartest City!\nOpen the game and enter challenge code: ${match?.code ?? ""}\nI'm playing for ${cityDisplay(cityKey, lang)} — who's smarter? From «Is Your City Smarter?» by Programmer's Diary`;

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
        return (
          <button
            key={`${question.ar}-${opt.label}`}
            type="button"
            disabled={disabled}
            onClick={() => onPick(i, opt.isCorrect)}
            aria-pressed={isPicked}
            className="font-display min-h-14 rounded-2xl px-3 py-3 text-lg font-extrabold active:scale-[0.97] disabled:opacity-100"
            style={{
              background: bg,
              color: revealed && (opt.isCorrect || isPicked) ? "#ffffff" : isPicked ? "#2a1e00" : "var(--text)",
            }}
          >
            {opt.label}
            {revealed && opt.isCorrect ? " ✓" : revealed && isPicked ? " ✗" : ""}
          </button>
        );
      })}
    </div>
  );

  const liveQuestion = questions[liveIndex];
  const liveOptions = useMemo(() => {
    if (!liveQuestion) return [];
    const opts = (lang === "ar" ? liveQuestion.optionsAr : liveQuestion.optionsEn).map((label, i) => ({
      label,
      isCorrect: i === liveQuestion.correct,
    }));
    return seededShuffle(opts, `smart-opts:${liveQuestion.ar}:${liveIndex}:${mode}`);
  }, [liveQuestion, lang, liveIndex, mode]);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-4 px-4 pb-safe">
      <Confetti show={phase === "result" && won} />
      <GameHeader t={t} title={t.smartTitle} accent={ACCENT} onBack={onBack} />

      {phase === "setup" && (
        <>
          <p className="text-center text-[var(--dim)]">{t.smartDesc}</p>
          <section className="rounded-[2rem] bg-gradient-to-br from-[#ffc93c] to-[#ff8a3c] p-5 text-center text-[#2a1e00]">
            <div className="font-display text-5xl font-black">5 ⚔️ 10{t.secondsShort}</div>
            <p className="mt-2 font-bold leading-relaxed">{t.smartHow}</p>
          </section>
          <section className="rounded-3xl bg-[var(--panel)] p-4">
            <label htmlFor="smart-city" className="font-bold text-[var(--dim)]">
              {t.pickCity}
            </label>
            <select
              id="smart-city"
              value={cityKey}
              onChange={(e) => {
                setCityKey(e.target.value);
                saveSetting("city", e.target.value);
              }}
              className="font-display mt-2 min-h-13 w-full rounded-2xl bg-[var(--bg-deep)] px-4 py-3 text-xl font-extrabold text-[var(--text)] outline-none focus:ring-2 focus:ring-[var(--accent)]"
            >
              {!CITIES.some((c) => c.id === cityKey) && <option value={cityKey}>{cityKey}</option>}
              {CITIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {lang === "ar" ? c.ar : c.en}
                </option>
              ))}
            </select>
            <label htmlFor="smart-name" className="mt-3 block font-bold text-[var(--dim)]">
              {t.yourNameOptional}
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
              className="mt-2 min-h-12 w-full rounded-2xl bg-[var(--bg-deep)] px-4 py-3 text-lg font-bold text-[var(--text)] outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </section>

          {dailyDoneScore !== null && (
            <section className="rounded-3xl bg-[var(--panel)] p-4 text-center">
              <p className="font-bold text-[var(--dim)]">{t.playedToday}</p>
              <div className="font-display mt-1 text-4xl font-black" style={{ color: ACCENT }}>
                {dailyDoneScore}
                <span className="text-xl text-[var(--dim)]"> {t.points}</span>
              </div>
            </section>
          )}

          <button
            type="button"
            onClick={() => void startSearch("public")}
            className="font-display min-h-16 rounded-full text-2xl font-black text-[#2a1e00] active:scale-[0.98]"
            style={{ background: ACCENT }}
          >
            ⚔️ {t.findOpponent}
            {mode === "daily" ? ` · ${t.daily}` : ""}
          </button>
          <button
            type="button"
            onClick={() => void startSearch("challenge")}
            className="font-display min-h-14 rounded-full bg-[var(--surface)] text-xl font-black text-[var(--surface-ink)] active:scale-[0.98]"
          >
            👥 {t.challengeFriend}
          </button>
          <p className="-mt-2 text-center text-sm text-[var(--dim)]">{t.challengeHint}</p>

          <section className="rounded-3xl bg-[var(--panel)] p-4">
            <label htmlFor="challenge-code" className="font-bold text-[var(--dim)]">
              {t.enterCode}
            </label>
            <div className="mt-2 flex gap-2">
              <input
                id="challenge-code"
                value={codeInput}
                {...FIELDS.joinChallenge.code}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                placeholder="ABC123"
                dir="ltr"
                className="font-display min-h-12 min-w-0 flex-1 rounded-2xl bg-[var(--bg-deep)] px-4 py-3 text-center text-xl font-black tracking-[0.3em] text-[var(--text)] outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
              <button
                type="button"
                onClick={() => void joinByCode()}
                disabled={codeInput.trim().length < 4}
                className="font-display min-h-12 shrink-0 rounded-full px-5 text-lg font-black text-[#2a1e00] disabled:opacity-40"
                style={{ background: ACCENT }}
              >
                {t.joinChallenge}
              </button>
            </div>
            {joinError && (
              <p className="mt-2 text-center font-bold text-[#ff8fab]" role="alert">{joinError}</p>
            )}
          </section>

          <CityLeaderboard lang={lang} t={t} cityKey={cityKey} today={today} />
        </>
      )}

      {phase === "searching" && (
        <>
          <section className="rounded-[2rem] bg-[var(--panel)] p-6 text-center">
            <div className="animate-pulse text-6xl" aria-hidden>🔎</div>
            <h2 className="font-display mt-3 text-2xl font-black">
              {searchKind === "challenge" ? t.waitingFriend : t.searching}
            </h2>
            <p className="mt-2 leading-relaxed text-[var(--dim)]">
              {searchError ? t.matchError : t.searchingHint}
            </p>
            <p className="font-display mt-3 text-xl font-black" style={{ color: ACCENT }} dir="ltr">
              {searchSecs}{t.secondsShort}
            </p>
            <p className="mt-1 font-bold text-[var(--dim)]">
              {cityDisplay(cityKey, lang)}{name.trim() ? ` · ${name.trim()}` : ""}
            </p>
          </section>

          {match?.code && (
            <section className="rounded-[2rem] bg-gradient-to-br from-[#ffc93c] to-[#ff8a3c] p-5 text-center text-[#2a1e00]">
              <p className="font-black">{t.yourChallengeCode}</p>
              <div className="font-display mt-1 text-5xl font-black tracking-[0.25em]" dir="ltr">
                {match.code}
              </div>
              <p className="mt-2 font-bold">{t.challengeHint}</p>
            </section>
          )}
          {match?.code && <ShareButtons t={t} text={challengeShareText} />}

          {showTraining && (
            <section className="rounded-3xl bg-[var(--panel)] p-4 text-center">
              <p className="font-bold text-[var(--dim)]">{searchError ? t.matchError : t.trainingNote}</p>
              <div className="mt-3 flex gap-2">
                {!searchError && (
                  <button
                    type="button"
                    onClick={() => setTrainingDismissedAt(Date.now())}
                    className="font-display min-h-13 flex-1 rounded-full px-3 py-3 text-lg font-black text-[#2a1e00]"
                    style={{ background: ACCENT }}
                  >
                    {t.keepWaiting}
                  </button>
                )}
                <button
                  type="button"
                  onClick={startTraining}
                  className="font-display min-h-13 flex-1 rounded-full bg-[var(--surface)] px-3 py-3 text-lg font-black text-[var(--surface-ink)]"
                >
                  🤖 {t.playTraining}
                </button>
              </div>
            </section>
          )}

          <button
            type="button"
            onClick={cancelSearch}
            className="font-display min-h-13 rounded-full bg-[var(--panel)] px-3 py-3 text-lg font-black"
          >
            {t.cancelSearch}
          </button>
        </>
      )}

      {phase === "live" && elapsed < 0 && (
        <section className="rounded-[2rem] bg-[var(--panel)] p-6 text-center">
          <div className="text-6xl" aria-hidden>⚔️</div>
          <h2 className="font-display mt-3 text-3xl font-black">{t.opponentFound}</h2>
          <p className="font-display mt-2 text-2xl font-extrabold">
            {cityDisplay(cityKey, lang)} {t.vs} {cityDisplay(oppCity, lang)}
          </p>
          <p className="mt-1 font-bold text-[var(--dim)]">{oppLabel}</p>
          <div className="font-display mt-4 text-7xl font-black" style={{ color: ACCENT }} aria-live="polite">
            {Math.max(1, Math.ceil(-elapsed / 1000))}
          </div>
          <p className="mt-2 font-bold text-[var(--dim)]">{t.getReady}</p>
        </section>
      )}

      {phase === "live" && elapsed >= 0 && elapsed < TOTAL_MS && liveQuestion && (
        <>
          {raceBars}
          <div className="flex items-center justify-between font-bold text-[var(--dim)]">
            <span>
              {t.question} {liveIndex + 1} {t.of} 5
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
          <div className="flex items-center justify-between font-bold text-[var(--dim)]">
            <span>
              {t.question} {botIndex + 1} {t.of} 5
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
              onClick={onBack}
              className="font-display min-h-13 flex-1 rounded-full bg-[var(--panel)] px-3 py-3 text-lg font-black"
            >
              {t.back}
            </button>
          </div>
          {mode === "daily" && <p className="text-center text-sm text-[var(--dim)]">{t.newDayTomorrow}</p>}
          <CityLeaderboard lang={lang} t={t} cityKey={cityKey} today={today} />
        </>
      )}
    </div>
  );
}

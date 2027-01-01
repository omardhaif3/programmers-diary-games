import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PAINTS, matchScore, mixPaints, paintById, recipeForSeed, rgbCss, type PaintId } from "../color";
import { rankTitle, strings } from "../i18n";
import { loadSetting, saveSetting, todayKey, type GameId, type Lang } from "../util";
import { Confetti, GameHeader, ScoreHero, ShareButtons } from "../components";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../../server/src/actions";
import { api } from "../api";

const FIELDS = actionFields<typeof Actions>();

const ACCENT = "#ff5a5f";
const MAX_DABS = 10;

interface City {
  id: string;
  ar: string;
  en: string;
}

export const CITIES: City[] = [
  { id: "jeddah", ar: "جدة", en: "Jeddah" },
  { id: "riyadh", ar: "الرياض", en: "Riyadh" },
  { id: "makkah", ar: "مكة المكرمة", en: "Makkah" },
  { id: "madinah", ar: "المدينة المنورة", en: "Madinah" },
  { id: "dammam", ar: "الدمام", en: "Dammam" },
  { id: "khobar", ar: "الخبر", en: "Khobar" },
  { id: "taif", ar: "الطائف", en: "Taif" },
  { id: "abha", ar: "أبها", en: "Abha" },
  { id: "tabuk", ar: "تبوك", en: "Tabuk" },
  { id: "sanaa", ar: "صنعاء", en: "Sanaa" },
  { id: "aden", ar: "عدن", en: "Aden" },
  { id: "taiz", ar: "تعز", en: "Taiz" },
  { id: "hodeidah", ar: "الحديدة", en: "Hodeidah" },
  { id: "cairo", ar: "القاهرة", en: "Cairo" },
  { id: "alexandria", ar: "الإسكندرية", en: "Alexandria" },
  { id: "giza", ar: "الجيزة", en: "Giza" },
  { id: "dubai", ar: "دبي", en: "Dubai" },
  { id: "abudhabi", ar: "أبوظبي", en: "Abu Dhabi" },
  { id: "sharjah", ar: "الشارقة", en: "Sharjah" },
  { id: "doha", ar: "الدوحة", en: "Doha" },
  { id: "kuwait", ar: "مدينة الكويت", en: "Kuwait City" },
  { id: "manama", ar: "المنامة", en: "Manama" },
  { id: "muscat", ar: "مسقط", en: "Muscat" },
  { id: "amman", ar: "عمّان", en: "Amman" },
  { id: "beirut", ar: "بيروت", en: "Beirut" },
  { id: "baghdad", ar: "بغداد", en: "Baghdad" },
  { id: "damascus", ar: "دمشق", en: "Damascus" },
  { id: "jerusalem", ar: "القدس", en: "Jerusalem" },
  { id: "khartoum", ar: "الخرطوم", en: "Khartoum" },
  { id: "rabat", ar: "الرباط", en: "Rabat" },
  { id: "casablanca", ar: "الدار البيضاء", en: "Casablanca" },
  { id: "algiers", ar: "الجزائر", en: "Algiers" },
  { id: "tunis", ar: "تونس", en: "Tunis" },
  { id: "tripoli", ar: "طرابلس", en: "Tripoli" },
  { id: "istanbul", ar: "إسطنبول", en: "Istanbul" },
  { id: "london", ar: "لندن", en: "London" },
  { id: "paris", ar: "باريس", en: "Paris" },
  { id: "newyork", ar: "نيويورك", en: "New York" },
];

export const cityDisplay = (key: string, lang: Lang): string => {
  const found = CITIES.find((c) => c.id === key);
  return found ? (lang === "ar" ? found.ar : found.en) : key;
};

type Phase = "setup" | "playing" | "result";
type Mode = "daily" | "free";

export function ColorGame({
  lang,
  dailyDoneScore,
  onBack,
  onDailyDone,
  onBest,
}: {
  lang: Lang;
  dailyDoneScore: number | null;
  onBack: () => void;
  onDailyDone: (game: GameId, score: number) => void;
  onBest: (game: GameId, score: number) => void;
}) {
  const t = strings(lang);
  const queryClient = useQueryClient();
  const [phase, setPhase] = useState<Phase>("setup");
  const [mode, setMode] = useState<Mode>("daily");
  const [cityKey, setCityKey] = useState<string>(() => loadSetting("city") ?? "jeddah");
  const [cityQuery, setCityQuery] = useState("");
  const [customCity, setCustomCity] = useState("");
  const [showCities, setShowCities] = useState(false);
  const [recipe, setRecipe] = useState<PaintId[]>([]);
  const [dabs, setDabs] = useState<PaintId[]>([]);
  const [splash, setSplash] = useState(0);
  const [result, setResult] = useState<{ score: number; dabs: PaintId[] } | null>(null);
  const [playerName, setPlayerName] = useState(() => loadSetting("player_name") ?? "");
  const [savedId, setSavedId] = useState<number | null>(null);
  const [saveError, setSaveError] = useState(false);
  const [boardScope, setBoardScope] = useState<"city" | "all">("city");

  const today = todayKey();
  const target = useMemo(() => (recipe.length ? mixPaints(recipe) : null), [recipe]);
  const mix = useMemo(() => (dabs.length ? mixPaints(dabs) : null), [dabs]);

  const board = useQuery({
    queryKey: ["leaderboard", today, boardScope === "city" ? cityKey : "all"],
    queryFn: () =>
      api.leaderboard({
        dateKey: today,
        city: boardScope === "city" ? cityKey : undefined,
        limit: 20,
      }),
    enabled: phase !== "playing",
    retry: false,
  });

  const saveScore = useMutation({
    mutationFn: () =>
      api.submitScore({
        city: cityKey,
        name: playerName.trim() || undefined,
        score: result?.score ?? 0,
        mode,
        dateKey: today,
        dabs: result?.dabs.length ?? 1,
      }),
    onSuccess: (data) => {
      setSavedId(data.id);
      setSaveError(false);
      saveSetting("player_name", playerName.trim());
      queryClient.invalidateQueries({ queryKey: ["leaderboard"] });
    },
    onError: () => setSaveError(true),
  });

  const start = (m: Mode) => {
    setMode(m);
    setRecipe(recipeForSeed(m === "daily" ? `daily:${today}` : `free:${Date.now()}:${Math.random()}`));
    setDabs([]);
    setResult(null);
    setSavedId(null);
    setSaveError(false);
    setPhase("playing");
  };

  const addDab = (id: PaintId) => {
    if (dabs.length >= MAX_DABS) return;
    setDabs([...dabs, id]);
    setSplash((s) => s + 1);
  };

  const submit = () => {
    if (!target || !mix) return;
    const score = matchScore(target, mix);
    setResult({ score, dabs });
    setPhase("result");
    if (mode === "daily") onDailyDone("color", score);
    else onBest("color", score);
  };

  const filteredCities = CITIES.filter(
    (c) =>
      cityQuery.trim() === "" ||
      c.ar.includes(cityQuery.trim()) ||
      c.en.toLowerCase().includes(cityQuery.trim().toLowerCase()),
  );

  const chooseCity = (key: string) => {
    setCityKey(key);
    saveSetting("city", key);
    setShowCities(false);
    setCityQuery("");
  };

  const shareText =
    result &&
    (lang === "ar"
      ? `🎨 طابق لون مدينتك — ${cityDisplay(cityKey, lang)}\nنتيجتي ${mode === "daily" ? "اليوم" : ""}: ${result.score}٪ 🏆 ${rankTitle(t, result.score)}\nتقدر تطابق لون اليوم؟ من «مدينتك أذكى؟» — يوميات مبرمج`
      : `🎨 Match Your City's Color — ${cityDisplay(cityKey, lang)}\nMy score: ${result.score}% 🏆 ${rankTitle(t, result.score)}\nCan you match today's color? From «Is Your City Smarter?» by Programmer's Diary`);

  const recipeChips = (list: PaintId[]) => {
    const counts = new Map<PaintId, number>();
    for (const id of list) counts.set(id, (counts.get(id) ?? 0) + 1);
    return (
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        {[...counts.entries()].map(([id, n]) => (
          <span
            key={id}
            className="flex items-center gap-1.5 rounded-full bg-[var(--panel)] py-1 pe-3 ps-1.5 text-sm font-bold"
          >
            <span
              className="h-5 w-5 rounded-full border border-white/25"
              style={{ background: rgbCss(mixPaints([id])) }}
            />
            {lang === "ar" ? paintById(id).nameAr : paintById(id).nameEn} ×{n}
          </span>
        ))}
      </div>
    );
  };

  const leaderboard = (
    <section className="rounded-3xl bg-[var(--panel)] p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-display text-lg font-extrabold">{t.leaderboard}</h2>
        <div className="flex rounded-full bg-[var(--bg-deep)] p-1 text-sm font-bold">
          {(["city", "all"] as const).map((scope) => (
            <button
              key={scope}
              type="button"
              onClick={() => setBoardScope(scope)}
              aria-pressed={boardScope === scope}
              className={`rounded-full px-3 py-1.5 ${boardScope === scope ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--dim)]"}`}
            >
              {scope === "city" ? `${t.boardCity}: ${cityDisplay(cityKey, lang)}` : t.boardAll}
            </button>
          ))}
        </div>
      </div>
      {board.isError ? (
        <p className="py-3 text-center text-sm text-[var(--dim)]">{t.boardOffline}</p>
      ) : board.data && board.data.rows.length > 0 ? (
        <>
          <ol className="space-y-1.5">
            {board.data.rows.map((row, i) => (
              <li
                key={row.id}
                className={`flex items-center gap-3 rounded-2xl px-3 py-2 ${
                  row.id === savedId ? "bg-[var(--accent)] font-black text-[var(--on-accent)]" : "bg-[var(--bg-deep)]"
                }`}
              >
                <span className="font-display w-7 text-center text-lg font-black">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate font-bold">
                  {row.name ?? t.anonymous}
                  {boardScope === "all" && (
                    <span className="text-sm font-medium opacity-70"> · {cityDisplay(row.city, lang)}</span>
                  )}
                </span>
                <span className="text-sm opacity-70">
                  {row.dabs} {t.dabs}
                </span>
                <span className="font-display text-lg font-black">{row.score}٪</span>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-center text-sm text-[var(--dim)]">
            {board.data.totalToday} {t.playersToday}
          </p>
        </>
      ) : (
        <p className="py-3 text-center text-sm text-[var(--dim)]">
          {board.isPending ? "…" : t.boardEmpty}
        </p>
      )}
    </section>
  );

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-4 px-4 pb-safe">
      <Confetti show={phase === "result" && (result?.score ?? 0) >= 80} />
      <GameHeader t={t} title={t.colorTitle} accent={ACCENT} onBack={onBack} />

      {phase === "setup" && (
        <>
          <p className="text-center text-[var(--dim)]">{t.colorDesc}</p>

          <section className="rounded-3xl bg-[var(--panel)] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-[var(--dim)]">{t.pickCity}</span>
              <span className="font-display text-2xl font-black">{cityDisplay(cityKey, lang)}</span>
            </div>
            <button
              type="button"
              onClick={() => setShowCities((v) => !v)}
              aria-expanded={showCities}
              className="mt-3 min-h-11 w-full rounded-full bg-[var(--panel-2)] px-4 font-bold active:scale-[0.98]"
            >
              {t.changeCity}
            </button>
            {showCities && (
              <div className="mt-3">
                <input
                  aria-label={t.searchCity}
                  value={cityQuery}
                  onChange={(e) => setCityQuery(e.target.value)}
                  placeholder={t.searchCity}
                  className="min-h-11 w-full rounded-2xl bg-[var(--bg-deep)] px-4 text-[var(--text)] outline-none placeholder:text-[var(--dim)] focus:ring-2 focus:ring-[var(--accent)]"
                />
                <div className="mt-3 flex max-h-52 flex-wrap gap-1.5 overflow-y-auto">
                  {filteredCities.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => chooseCity(c.id)}
                      aria-pressed={cityKey === c.id}
                      className={`min-h-10 rounded-full px-3.5 font-bold active:scale-95 ${
                        cityKey === c.id
                          ? "bg-[var(--accent)] text-[var(--on-accent)]"
                          : "bg-[var(--bg-deep)] text-[var(--text)]"
                      }`}
                    >
                      {lang === "ar" ? c.ar : c.en}
                    </button>
                  ))}
                </div>
                <div className="mt-3 flex gap-2">
                  <input
                    aria-label={t.customCity}
                    {...FIELDS.submitScore.city}
                    value={customCity}
                    onChange={(e) => setCustomCity(e.target.value)}
                    placeholder={t.customCity}
                    className="min-h-11 min-w-0 flex-1 rounded-2xl bg-[var(--bg-deep)] px-4 text-[var(--text)] outline-none placeholder:text-[var(--dim)] focus:ring-2 focus:ring-[var(--accent)]"
                  />
                  <button
                    type="button"
                    disabled={!customCity.trim()}
                    onClick={() => {
                      chooseCity(customCity.trim());
                      setCustomCity("");
                    }}
                    className="min-h-11 shrink-0 rounded-full bg-[var(--teal)] px-4 font-black text-[#04211d] disabled:opacity-40"
                  >
                    {t.useCity}
                  </button>
                </div>
              </div>
            )}
          </section>

          {dailyDoneScore !== null ? (
            <section className="rounded-3xl bg-[var(--panel)] p-5 text-center">
              <p className="font-bold text-[var(--dim)]">
                {t.playedToday} · {cityDisplay(cityKey, lang)}
              </p>
              <div className="font-display mt-1 text-6xl font-black" style={{ color: ACCENT }}>
                {dailyDoneScore}٪
              </div>
              <p className="mt-1 font-bold">{rankTitle(t, dailyDoneScore)}</p>
              <p className="mt-2 text-sm text-[var(--dim)]">{t.newDayTomorrow}</p>
            </section>
          ) : (
            <button
              type="button"
              onClick={() => start("daily")}
              className="font-display min-h-16 rounded-full text-2xl font-black text-white shadow-lg active:scale-[0.98]"
              style={{ background: ACCENT }}
            >
              {t.startDaily}
            </button>
          )}
          <button
            type="button"
            onClick={() => start("free")}
            className="font-display min-h-14 rounded-full bg-[var(--surface)] text-xl font-black text-[var(--surface-ink)] active:scale-[0.98]"
          >
            {t.startFree}
          </button>
          <p className="text-center text-sm text-[var(--dim)]">{t.colorHow}</p>
          {leaderboard}
        </>
      )}

      {phase === "playing" && target && (
        <>
          <p className="text-center font-bold text-[var(--dim)]">
            {mode === "daily" ? t.daily : t.free} · {cityDisplay(cityKey, lang)}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <figure>
              <div
                className="paint-blob aspect-[4/3] w-full rounded-[2rem]"
                style={{ background: rgbCss(target) }}
                role="img"
                aria-label={mode === "daily" ? t.targetColor : t.targetColorFree}
              />
              <figcaption className="mt-2 text-center font-black">
                {mode === "daily" ? t.targetColor : t.targetColorFree}
              </figcaption>
            </figure>
            <figure>
              <div
                key={splash}
                className={`paint-blob aspect-[4/3] w-full rounded-[2rem] ${dabs.length ? "mix-splash" : ""}`}
                style={{
                  background: mix ? rgbCss(mix) : "repeating-conic-gradient(#2a2a4d 0% 25%, #23233f 0% 50%) 0 0/28px 28px",
                }}
                role="img"
                aria-label={t.yourMix}
              />
              <figcaption className="mt-2 text-center font-black">{t.yourMix}</figcaption>
            </figure>
          </div>

          <div className="flex items-center justify-center gap-1.5" aria-label={`${dabs.length} ${t.dabs}`}>
            {Array.from({ length: MAX_DABS }, (_, i) => {
              const id = dabs[i];
              return (
                <span
                  key={i}
                  className={`h-6 w-6 rounded-full border-2 ${id ? "dab-pop border-white/40" : "border-dashed border-[var(--border)]"}`}
                  style={id ? { background: rgbCss(mixPaints([id])) } : undefined}
                />
              );
            })}
            <span className="ms-2 font-black text-[var(--dim)]">
              {dabs.length}/{MAX_DABS}
            </span>
          </div>
          {dabs.length === 0 && <p className="text-center text-sm text-[var(--dim)]">{t.emptyMix}</p>}

          <div className="grid grid-cols-4 gap-2.5">
            {PAINTS.map((paint) => (
              <button
                key={paint.id}
                type="button"
                onClick={() => addDab(paint.id)}
                disabled={dabs.length >= MAX_DABS}
                aria-label={`${lang === "ar" ? paint.nameAr : paint.nameEn}`}
                className="flex flex-col items-center gap-1 disabled:opacity-40"
              >
                <span
                  className="paint-pot block aspect-square w-full rounded-[1.4rem] border border-white/20"
                  style={{ background: rgbCss(mixPaints([paint.id])) }}
                />
                <span className="text-xs font-bold text-[var(--dim)]">
                  {lang === "ar" ? paint.nameAr : paint.nameEn}
                </span>
              </button>
            ))}
          </div>

          <div className="mt-auto flex gap-2 pb-2">
            <button
              type="button"
              onClick={() => setDabs(dabs.slice(0, -1))}
              disabled={dabs.length === 0}
              className="min-h-13 flex-1 rounded-full bg-[var(--panel)] px-3 py-3 font-black disabled:opacity-40"
            >
              {t.undo}
            </button>
            <button
              type="button"
              onClick={() => setDabs([])}
              disabled={dabs.length === 0}
              className="min-h-13 flex-1 rounded-full bg-[var(--panel)] px-3 py-3 font-black disabled:opacity-40"
            >
              {t.clear}
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={dabs.length === 0}
              className="font-display min-h-13 flex-[2] rounded-full px-3 py-3 text-lg font-black text-white disabled:opacity-40"
              style={{ background: ACCENT }}
            >
              {t.submitMix}
            </button>
          </div>
        </>
      )}

      {phase === "result" && result && target && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <figure>
              <div className="paint-blob aspect-[4/3] w-full rounded-[2rem]" style={{ background: rgbCss(target) }} />
              <figcaption className="mt-2 text-center text-sm font-black text-[var(--dim)]">
                {mode === "daily" ? t.targetColor : t.targetColorFree}
              </figcaption>
            </figure>
            <figure>
              <div
                className="paint-blob aspect-[4/3] w-full rounded-[2rem]"
                style={{ background: rgbCss(mixPaints(result.dabs)) }}
              />
              <figcaption className="mt-2 text-center text-sm font-black text-[var(--dim)]">{t.yourMix}</figcaption>
            </figure>
          </div>

          <ScoreHero score={String(result.score)} suffix="٪" rank={rankTitle(t, result.score)} accent={ACCENT} />
          <p className="-mt-2 text-center font-bold text-[var(--dim)]">
            {cityDisplay(cityKey, lang)} · {result.dabs.length} {t.dabs}
          </p>

          <div className="space-y-2">
            <p className="text-center text-sm font-bold text-[var(--dim)]">{t.secretRecipe}</p>
            {recipeChips(recipe)}
            <p className="pt-1 text-center text-sm font-bold text-[var(--dim)]">{t.yourRecipe}</p>
            {recipeChips(result.dabs)}
          </div>

          {savedId === null ? (
            <section className="rounded-3xl bg-[var(--panel)] p-4">
              <div className="flex gap-2">
                <input
                  aria-label={t.yourName}
                  {...FIELDS.submitScore.name}
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  placeholder={t.yourName}
                  className="min-h-12 min-w-0 flex-1 rounded-full bg-[var(--bg-deep)] px-4 text-[var(--text)] outline-none placeholder:text-[var(--dim)] focus:ring-2 focus:ring-[var(--accent)]"
                />
                <button
                  type="button"
                  onClick={() => saveScore.mutate()}
                  disabled={saveScore.isPending}
                  className="min-h-12 shrink-0 rounded-full bg-[var(--accent)] px-4 font-black text-[var(--on-accent)] disabled:opacity-50"
                >
                  {t.saveScore}
                </button>
              </div>
              {saveError && <p className="mt-2 text-center text-sm text-[var(--dim)]">{t.boardOffline}</p>}
            </section>
          ) : (
            <p className="text-center font-black text-[var(--teal)]">{t.savedScore}</p>
          )}

          {shareText && <ShareButtons t={t} text={shareText} />}

          <div className="flex gap-2 pb-2">
            <button
              type="button"
              onClick={() => start("free")}
              className="font-display min-h-13 flex-1 rounded-full bg-[var(--surface)] px-3 py-3 text-lg font-black text-[var(--surface-ink)]"
            >
              {t.freePlay}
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
          {leaderboard}
        </>
      )}
    </div>
  );
}

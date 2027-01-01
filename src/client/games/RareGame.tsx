import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { rankTitle, strings } from "../i18n";
import {
  hashSeed,
  normalizeAnswer,
  seededShuffle,
  todayKey,
  type GameId,
  type Lang,
} from "../util";
import { Confetti, GameHeader, ScoreHero, ShareButtons } from "../components";
import { api } from "../api";

const ACCENT = "#7c5cff";

/** [Arabic answer, English answer, approx. % of players who pick it] */
type BankEntry = [string, string, number];

interface Prompt {
  id: string;
  ar: string;
  en: string;
  bank: BankEntry[];
}

const PROMPTS: Prompt[] = [
  { id: "city-m", ar: "اذكر مدينة تبدأ بحرف الميم", en: "Name a city starting with M", bank: [["مكة", "Makkah", 22], ["المدينة المنورة", "Madinah", 18], ["مسقط", "Muscat", 12], ["المنامة", "Manama", 9], ["مراكش", "Marrakech", 8], ["ميلانو", "Milan", 6], ["موسكو", "Moscow", 5], ["مدريد", "Madrid", 4]] },
  { id: "fruit-red", ar: "اذكر فاكهة حمراء", en: "Name a red fruit", bank: [["فراولة", "Strawberry", 30], ["تفاح", "Apple", 25], ["بطيخ", "Watermelon", 15], ["كرز", "Cherry", 12], ["رمان", "Pomegranate", 8], ["عنب", "Grapes", 4]] },
  { id: "desert-animal", ar: "اذكر حيواناً يعيش في الصحراء", en: "Name an animal that lives in the desert", bank: [["جمل", "Camel", 45], ["ثعلب", "Fox", 15], ["عقرب", "Scorpion", 12], ["ضب", "Lizard", 8], ["غزال", "Gazelle", 7], ["أفعى", "Snake", 5]] },
  { id: "color", ar: "اذكر لوناً", en: "Name a color", bank: [["أزرق", "Blue", 20], ["أحمر", "Red", 18], ["أخضر", "Green", 15], ["أسود", "Black", 12], ["أبيض", "White", 10], ["أصفر", "Yellow", 8], ["وردي", "Pink", 6], ["بنفسجي", "Purple", 5]] },
  { id: "job", ar: "اذكر مهنة", en: "Name a profession", bank: [["طبيب", "Doctor", 22], ["معلم", "Teacher", 20], ["مهندس", "Engineer", 18], ["مبرمج", "Programmer", 12], ["محامي", "Lawyer", 7], ["طيار", "Pilot", 6], ["طباخ", "Chef", 5]] },
  { id: "africa", ar: "اذكر دولة في أفريقيا", en: "Name a country in Africa", bank: [["مصر", "Egypt", 30], ["المغرب", "Morocco", 15], ["الجزائر", "Algeria", 12], ["تونس", "Tunisia", 10], ["السودان", "Sudan", 8], ["نيجيريا", "Nigeria", 6], ["كينيا", "Kenya", 5], ["إثيوبيا", "Ethiopia", 4]] },
  { id: "kitchen", ar: "اذكر شيئاً في المطبخ", en: "Name something in a kitchen", bank: [["ثلاجة", "Fridge", 20], ["فرن", "Oven", 18], ["سكين", "Knife", 15], ["ملعقة", "Spoon", 12], ["قدر", "Pot", 10], ["خلاط", "Blender", 8], ["صحن", "Plate", 7]] },
  { id: "sport", ar: "اذكر رياضة", en: "Name a sport", bank: [["كرة القدم", "Football", 45], ["كرة السلة", "Basketball", 15], ["السباحة", "Swimming", 12], ["التنس", "Tennis", 8], ["الجري", "Running", 7], ["الملاكمة", "Boxing", 5]] },
  { id: "instrument", ar: "اذكر آلة موسيقية", en: "Name a musical instrument", bank: [["عود", "Oud", 25], ["بيانو", "Piano", 22], ["جيتار", "Guitar", 18], ["كمان", "Violin", 12], ["طبلة", "Drum", 8], ["ناي", "Flute", 6]] },
  { id: "planet", ar: "اذكر كوكباً", en: "Name a planet", bank: [["المريخ", "Mars", 30], ["الأرض", "Earth", 25], ["المشتري", "Jupiter", 15], ["زحل", "Saturn", 12], ["الزهرة", "Venus", 8], ["عطارد", "Mercury", 4]] },
  { id: "hot-drink", ar: "اذكر مشروباً ساخناً", en: "Name a hot drink", bank: [["قهوة", "Coffee", 40], ["شاي", "Tea", 35], ["كاكاو", "Cocoa", 8], ["يانسون", "Anise", 4], ["نعناع", "Mint tea", 4]] },
  { id: "bird", ar: "اذكر طائراً", en: "Name a bird", bank: [["حمامة", "Pigeon", 20], ["صقر", "Falcon", 18], ["نسر", "Eagle", 15], ["ببغاء", "Parrot", 12], ["بطريق", "Penguin", 10], ["بومة", "Owl", 8], ["عصفور", "Sparrow", 7]] },
  { id: "car", ar: "اذكر ماركة سيارات", en: "Name a car brand", bank: [["تويوتا", "Toyota", 30], ["هيونداي", "Hyundai", 15], ["مرسيدس", "Mercedes", 12], ["بي إم دبليو", "BMW", 10], ["كيا", "Kia", 9], ["نيسان", "Nissan", 8], ["فورد", "Ford", 6]] },
  { id: "sea", ar: "اذكر كائناً يعيش في البحر", en: "Name a sea creature", bank: [["سمك", "Fish", 25], ["قرش", "Shark", 20], ["دولفين", "Dolphin", 18], ["حوت", "Whale", 12], ["أخطبوط", "Octopus", 8], ["سلحفاة", "Turtle", 7]] },
  { id: "subject", ar: "اذكر مادة دراسية", en: "Name a school subject", bank: [["رياضيات", "Math", 30], ["عربي", "Arabic", 20], ["إنجليزي", "English", 15], ["علوم", "Science", 12], ["تاريخ", "History", 8], ["جغرافيا", "Geography", 6]] },
  { id: "flower", ar: "اذكر زهرة", en: "Name a flower", bank: [["ورد", "Rose", 35], ["ياسمين", "Jasmine", 20], ["عباد الشمس", "Sunflower", 12], ["توليب", "Tulip", 10], ["فل", "Arabian jasmine", 8], ["نرجس", "Daffodil", 5]] },
  { id: "capital", ar: "اذكر عاصمة عربية", en: "Name an Arab capital", bank: [["الرياض", "Riyadh", 25], ["القاهرة", "Cairo", 22], ["أبوظبي", "Abu Dhabi", 10], ["الدوحة", "Doha", 10], ["الكويت", "Kuwait City", 8], ["عمّان", "Amman", 7], ["بغداد", "Baghdad", 6], ["دمشق", "Damascus", 5]] },
  { id: "hero", ar: "اذكر بطلاً خارقاً", en: "Name a superhero", bank: [["سوبرمان", "Superman", 25], ["باتمان", "Batman", 25], ["سبايدرمان", "Spider-Man", 20], ["آيرون مان", "Iron Man", 12], ["هالك", "Hulk", 8]] },
  { id: "app", ar: "اذكر تطبيقاً في جوالك", en: "Name an app on your phone", bank: [["واتساب", "WhatsApp", 32], ["إنستغرام", "Instagram", 20], ["يوتيوب", "YouTube", 18], ["تيك توك", "TikTok", 15], ["سناب شات", "Snapchat", 6], ["إكس", "X", 5]] },
  { id: "breakfast", ar: "اذكر أكلة فطور", en: "Name a breakfast food", bank: [["فول", "Foul", 20], ["بيض", "Eggs", 20], ["جبن", "Cheese", 15], ["تمر", "Dates", 10], ["خبز", "Bread", 10], ["عسل", "Honey", 8], ["شكشوكة", "Shakshuka", 7], ["مناقيش", "Manakish", 5]] },
];

interface Scored {
  prompt: Prompt;
  answer: string;
  share: number | null; // null = very rare (not in common bank)
  points: number;
}

function scoreAnswer(prompt: Prompt, answer: string): Scored {
  const norm = normalizeAnswer(answer);
  const hit = prompt.bank.find(
    ([ar, en]) => normalizeAnswer(ar) === norm || normalizeAnswer(en) === norm,
  );
  if (hit) {
    const share = hit[2];
    return { prompt, answer, share, points: Math.round(100 - share) };
  }
  // Unknown answer: seeded small share so the same rare answer scores the same.
  const share = 0.5 + (hashSeed(`${prompt.id}:${norm}`) % 350) / 100; // 0.5–4.0%
  return { prompt, answer, share: null, points: Math.round(100 - share) };
}

type Phase = "setup" | "playing" | "result";
type Mode = "daily" | "free";

export function RareGame({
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
  const today = todayKey();
  const [phase, setPhase] = useState<Phase>("setup");
  const [mode, setMode] = useState<Mode>("daily");
  const [prompts, setPrompts] = useState<Prompt[]>([]);
  const [answers, setAnswers] = useState<string[]>(Array(7).fill(""));
  const [index, setIndex] = useState(0);
  const [scored, setScored] = useState<Scored[]>([]);
  const [storedCounts, setStoredCounts] = useState<Record<string, number>>({});

  const total = useMemo(() => scored.reduce((sum, s) => sum + s.points, 0), [scored]);
  const pct = Math.round((total / 700) * 100);

  const submitAnswers = useMutation({
    mutationFn: (list: Scored[]) =>
      api.submitRareAnswers({
        answers: list.map((s) => ({
          promptId: s.prompt.id,
          answerNorm: normalizeAnswer(s.answer).slice(0, 80),
          answerText: s.answer.trim().slice(0, 80),
        })),
      }),
    onSuccess: (data) => {
      const map: Record<string, number> = {};
      for (const c of data.counts) map[c.promptId] = c.count;
      setStoredCounts(map);
    },
    onError: () => {
      /* static/offline: scoring already done locally */
    },
  });

  const start = (m: Mode) => {
    setMode(m);
    setPrompts(
      seededShuffle(PROMPTS, m === "daily" ? `rare:${today}` : `rare-free:${Date.now()}`).slice(0, 7),
    );
    setAnswers(Array(7).fill(""));
    setIndex(0);
    setScored([]);
    setStoredCounts({});
    setPhase("playing");
  };

  const finish = () => {
    const list = prompts.map((p, i) => scoreAnswer(p, (answers[i] ?? "").trim()));
    setScored(list);
    setPhase("result");
    const tot = list.reduce((sum, s) => sum + s.points, 0);
    if (mode === "daily") onDailyDone("rare", tot);
    else onBest("rare", tot);
    submitAnswers.mutate(list);
  };

  const current = prompts[index];
  const currentAnswer = answers[index] ?? "";
  const allAnswered = answers.every((a) => a.trim().length >= 2);

  const shareText =
    lang === "ar"
      ? `🧠 الإجابة النادرة\nمجموع نقاطي ${mode === "daily" ? "اليوم" : ""}: ${total} من ٧٠٠ 🏆 ${rankTitle(t, pct)}\nتقدر تجيب إجابات أندر مني؟ من «مدينتك أذكى؟» — يوميات مبرمج`
      : `🧠 The Rare Answer\nMy total: ${total} / 700 🏆 ${rankTitle(t, pct)}\nCan you find rarer answers? From «Is Your City Smarter?» by Programmer's Diary`;

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-4 px-4 pb-safe">
      <Confetti show={phase === "result" && pct >= 80} />
      <GameHeader t={t} title={t.rareTitle} accent="#a78bfa" onBack={onBack} />

      {phase === "setup" && (
        <>
          <p className="text-center text-[var(--dim)]">{t.rareDesc}</p>
          <div className="rounded-3xl bg-[var(--panel)] p-5 text-center">
            <div className="font-display text-6xl font-black" style={{ color: "#a78bfa" }}>
              ٧
            </div>
            <p className="mt-2 font-bold">{t.rareHow}</p>
            <p className="mt-2 text-sm text-[var(--dim)]">{t.rarityNote}</p>
          </div>
          {dailyDoneScore !== null ? (
            <section className="rounded-3xl bg-[var(--panel)] p-5 text-center">
              <p className="font-bold text-[var(--dim)]">{t.playedToday}</p>
              <div className="font-display mt-1 text-6xl font-black" style={{ color: "#a78bfa" }}>
                {dailyDoneScore}
                <span className="text-2xl text-[var(--dim)]"> / 700</span>
              </div>
              <p className="mt-2 text-sm text-[var(--dim)]">{t.newDayTomorrow}</p>
            </section>
          ) : (
            <button
              type="button"
              onClick={() => start("daily")}
              className="font-display min-h-16 rounded-full text-2xl font-black text-white active:scale-[0.98]"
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
        </>
      )}

      {phase === "playing" && current && (
        <>
          <div className="flex items-center justify-center gap-1.5" aria-hidden>
            {prompts.map((p, i) => (
              <span
                key={p.id}
                className="h-2.5 rounded-full transition-all"
                style={{
                  width: i === index ? 28 : 10,
                  background:
                    i === index ? ACCENT : (answers[i] ?? "").trim() ? "var(--teal)" : "var(--border)",
                }}
              />
            ))}
          </div>
          <p className="text-center font-bold text-[var(--dim)]">
            {t.questionOf} {index + 1} {t.of} 7 · {mode === "daily" ? t.daily : t.free}
          </p>
          <section className="rounded-[2rem] bg-[var(--surface)] p-6 text-center text-[var(--surface-ink)]">
            <h2 className="font-display text-3xl font-black leading-snug">
              {lang === "ar" ? current.ar : current.en}
            </h2>
          </section>
          <input
            aria-label={lang === "ar" ? current.ar : current.en}
            value={currentAnswer}
            maxLength={80}
            autoFocus
            onChange={(e) => {
              const next = [...answers];
              next[index] = e.target.value;
              setAnswers(next);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && currentAnswer.trim().length >= 2) {
                if (index < 6) setIndex(index + 1);
                else if (allAnswered) finish();
              }
            }}
            placeholder={t.answerPlaceholder}
            className="font-display min-h-16 w-full rounded-full bg-[var(--panel)] px-6 text-center text-2xl font-extrabold text-[var(--text)] outline-none placeholder:text-base placeholder:text-[var(--dim)] focus:ring-2"
            style={{ ["--tw-ring-color" as string]: ACCENT }}
          />
          <div className="mt-auto flex gap-2 pb-2">
            <button
              type="button"
              onClick={() => setIndex(Math.max(0, index - 1))}
              disabled={index === 0}
              className="min-h-13 flex-1 rounded-full bg-[var(--panel)] px-3 py-3 font-black disabled:opacity-40"
            >
              {t.prev}
            </button>
            {index < 6 ? (
              <button
                type="button"
                onClick={() => setIndex(index + 1)}
                disabled={currentAnswer.trim().length < 2}
                className="font-display min-h-13 flex-[2] rounded-full px-3 py-3 text-lg font-black text-white disabled:opacity-40"
                style={{ background: ACCENT }}
              >
                {t.next}
              </button>
            ) : (
              <button
                type="button"
                onClick={finish}
                disabled={!allAnswered}
                className="font-display min-h-13 flex-[2] rounded-full px-3 py-3 text-lg font-black text-white disabled:opacity-40"
                style={{ background: ACCENT }}
              >
                {t.finish}
              </button>
            )}
          </div>
        </>
      )}

      {phase === "result" && (
        <>
          <ScoreHero score={String(total)} suffix=" / 700" rank={rankTitle(t, pct)} accent="#a78bfa" />
          <p className="-mt-2 text-center font-bold text-[var(--dim)]">{t.totalPoints}</p>
          <ol className="space-y-2">
            {scored.map((s) => {
              const stored = storedCounts[s.prompt.id];
              return (
                <li key={s.prompt.id} className="rounded-3xl bg-[var(--panel)] p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[var(--dim)]">
                        {lang === "ar" ? s.prompt.ar : s.prompt.en}
                      </p>
                      <p className="font-display truncate text-xl font-extrabold">{s.answer}</p>
                      <p className="mt-0.5 text-sm text-[var(--dim)]">
                        {s.share !== null
                          ? `${t.choseIt} ${s.share}٪ ${t.ofPlayers}`
                          : t.veryRare}
                        {stored !== undefined && stored > 1
                          ? ` · ${t.alsoChose} ${stored - 1} ${t.players}`
                          : ""}
                      </p>
                    </div>
                    <span
                      className="font-display shrink-0 rounded-full px-3 py-1 text-lg font-black text-white"
                      style={{ background: s.points >= 90 ? "var(--teal)" : s.points >= 75 ? ACCENT : "#3a3a63" }}
                    >
                      {s.points}
                    </span>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--bg-deep)]">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${s.points}%`, background: s.points >= 90 ? "var(--teal)" : ACCENT }}
                    />
                  </div>
                </li>
              );
            })}
          </ol>
          <p className="text-center text-xs text-[var(--dim)]">{t.rarityNote}</p>
          <ShareButtons t={t} text={shareText} />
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
        </>
      )}
    </div>
  );
}

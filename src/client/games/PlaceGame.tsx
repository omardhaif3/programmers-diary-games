import { useMemo, useState } from "react";
import { rankTitle, strings } from "../i18n";
import { seededShuffle, todayKey, type GameId, type Lang } from "../util";
import { Confetti, GameHeader, ScoreHero, ShareButtons } from "../components";

const ACCENT = "#00b8a9";

interface Scene {
  id: string;
  clueAr: string;
  clueEn: string;
  placeAr: string;
  placeEn: string;
  options: [string, string][]; // [ar, en] including the correct one
  year: number;
  factAr: string;
  factEn: string;
}

const SCENES: Scene[] = [
  {
    id: "eiffel",
    clueAr: "برج حديدي عملاق يفتح أبوابه للزوار في معرض عالمي، وكان أطول بناء صنعه الإنسان وقتها.",
    clueEn: "A giant iron tower opens to visitors at a world exhibition — the tallest human-made structure of its time.",
    placeAr: "باريس، فرنسا",
    placeEn: "Paris, France",
    options: [["باريس، فرنسا", "Paris, France"], ["لندن، بريطانيا", "London, UK"], ["بروكسل، بلجيكا", "Brussels, Belgium"], ["روما، إيطاليا", "Rome, Italy"]],
    year: 1889,
    factAr: "اكتمل بناء برج إيفل عام 1889 لمعرض باريس العالمي.",
    factEn: "The Eiffel Tower was completed in 1889 for the Paris World's Fair.",
  },
  {
    id: "suez",
    clueAr: "سفن تعبر لأول مرة قناة مائية جديدة تصل البحر الأحمر بالبحر المتوسط.",
    clueEn: "Ships cross for the first time a new waterway linking the Red Sea to the Mediterranean.",
    placeAr: "مصر",
    placeEn: "Egypt",
    options: [["مصر", "Egypt"], ["بنما", "Panama"], ["تركيا", "Turkey"], ["اليونان", "Greece"]],
    year: 1869,
    factAr: "افتُتحت قناة السويس عام 1869 بعد عشر سنوات من الحفر.",
    factEn: "The Suez Canal opened in 1869 after ten years of digging.",
  },
  {
    id: "wright",
    clueAr: "أخوان ينجحان في أول طيران بمحرك لطائرة أثقل من الهواء، فوق رمال شاطئ هادئ.",
    clueEn: "Two brothers achieve the first powered flight of a heavier-than-air plane over quiet beach sands.",
    placeAr: "أمريكا",
    placeEn: "USA",
    options: [["أمريكا", "USA"], ["فرنسا", "France"], ["ألمانيا", "Germany"], ["بريطانيا", "Britain"]],
    year: 1903,
    factAr: "طار الأخوان رايت أول مرة عام 1903 في كيتي هوك بولاية نورث كارولاينا.",
    factEn: "The Wright brothers first flew in 1903 at Kitty Hawk, North Carolina.",
  },
  {
    id: "tut",
    clueAr: "عالم آثار يفتح مقبرة ملك شاب مليئة بالذهب، لم يمسّها أحد منذ آلاف السنين.",
    clueEn: "An archaeologist opens a young king's tomb full of gold, untouched for thousands of years.",
    placeAr: "مصر",
    placeEn: "Egypt",
    options: [["مصر", "Egypt"], ["العراق", "Iraq"], ["المكسيك", "Mexico"], ["الصين", "China"]],
    year: 1922,
    factAr: "اكتشف هوارد كارتر مقبرة توت عنخ آمون عام 1922 في وادي الملوك.",
    factEn: "Howard Carter discovered Tutankhamun's tomb in 1922 in the Valley of the Kings.",
  },
  {
    id: "worldcup",
    clueAr: "أول بطولة كأس عالم لكرة القدم تنطلق، والبلد المضيف يفوز بالكأس.",
    clueEn: "The first football World Cup kicks off — and the host country wins it.",
    placeAr: "الأوروغواي",
    placeEn: "Uruguay",
    options: [["الأوروغواي", "Uruguay"], ["البرازيل", "Brazil"], ["إيطاليا", "Italy"], ["الأرجنتين", "Argentina"]],
    year: 1930,
    factAr: "أقيمت أول كأس عالم عام 1930 في الأوروغواي وفازت بها الأوروغواي.",
    factEn: "The first World Cup was held in Uruguay in 1930, and Uruguay won it.",
  },
  {
    id: "sputnik",
    clueAr: "كرة معدنية صغيرة تدور حول الأرض وتصدر صوت «بيب بيب» — أول قمر صناعي في التاريخ.",
    clueEn: "A small metal ball orbits Earth beeping — the first artificial satellite in history.",
    placeAr: "الاتحاد السوفيتي",
    placeEn: "Soviet Union",
    options: [["الاتحاد السوفيتي", "Soviet Union"], ["أمريكا", "USA"], ["الصين", "China"], ["فرنسا", "France"]],
    year: 1957,
    factAr: "أطلق الاتحاد السوفيتي القمر سبوتنيك 1 عام 1957.",
    factEn: "The Soviet Union launched Sputnik 1 in 1957.",
  },
  {
    id: "moon",
    clueAr: "رائد فضاء يخطو أول خطوة بشرية على سطح القمر ويقول: «خطوة صغيرة لإنسان…»",
    clueEn: "An astronaut takes the first human step on the Moon: “One small step for man…”",
    placeAr: "القمر",
    placeEn: "The Moon",
    options: [["القمر", "The Moon"], ["المريخ", "Mars"], ["محطة فضائية", "A space station"], ["قاع المحيط", "Ocean floor"]],
    year: 1969,
    factAr: "هبط نيل أرمسترونغ على القمر عام 1969 ضمن مهمة أبولو 11.",
    factEn: "Neil Armstrong landed on the Moon in 1969 on Apollo 11.",
  },
  {
    id: "berlin",
    clueAr: "حشود تحتفل فوق جدار كان يقسم مدينة أوروبية إلى نصفين منذ عقود، وتبدأ بهدمه.",
    clueEn: "Crowds celebrate atop a wall that split a European city in two for decades, and start tearing it down.",
    placeAr: "برلين، ألمانيا",
    placeEn: "Berlin, Germany",
    options: [["برلين، ألمانيا", "Berlin, Germany"], ["فيينا، النمسا", "Vienna, Austria"], ["وارسو، بولندا", "Warsaw, Poland"], ["براغ، التشيك", "Prague, Czechia"]],
    year: 1989,
    factAr: "سقط جدار برلين عام 1989، ومهد ذلك لتوحيد ألمانيا.",
    factEn: "The Berlin Wall fell in 1989, paving the way for German reunification.",
  },
  {
    id: "burj",
    clueAr: "أطول برج في العالم يفتح أبوابه، قمته تخترق السحاب فوق مدينة صحراوية حديثة.",
    clueEn: "The world's tallest tower opens, its spire piercing the clouds over a modern desert city.",
    placeAr: "دبي، الإمارات",
    placeEn: "Dubai, UAE",
    options: [["دبي، الإمارات", "Dubai, UAE"], ["الدوحة، قطر", "Doha, Qatar"], ["الرياض، السعودية", "Riyadh, Saudi Arabia"], ["كوالالمبور، ماليزيا", "Kuala Lumpur, Malaysia"]],
    year: 2010,
    factAr: "افتُتح برج خليفة في دبي عام 2010 بارتفاع 828 متراً.",
    factEn: "Burj Khalifa opened in Dubai in 2010, standing 828 metres tall.",
  },
  {
    id: "olympics",
    clueAr: "أول ألعاب أولمبية حديثة تُقام في المدينة التي وُلدت فيها الألعاب قبل آلاف السنين.",
    clueEn: "The first modern Olympic Games are held in the city where the Games were born thousands of years earlier.",
    placeAr: "أثينا، اليونان",
    placeEn: "Athens, Greece",
    options: [["أثينا، اليونان", "Athens, Greece"], ["روما، إيطاليا", "Rome, Italy"], ["باريس، فرنسا", "Paris, France"], ["لندن، بريطانيا", "London, UK"]],
    year: 1896,
    factAr: "أقيمت أول أولمبياد حديثة عام 1896 في أثينا.",
    factEn: "The first modern Olympics were held in Athens in 1896.",
  },
];

/** Original flat SVG illustrations, one per scene. */
function SceneArt({ id }: { id: string }) {
  const sky = (from: string, to: string) => (
    <>
      <defs>
        <linearGradient id={`sky-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={from} />
          <stop offset="100%" stopColor={to} />
        </linearGradient>
      </defs>
      <rect width="400" height="260" fill={`url(#sky-${id})`} />
    </>
  );
  const sun = (cx: number, cy: number, r: number, fill = "#ffd93c") => (
    <circle cx={cx} cy={cy} r={r} fill={fill} opacity="0.95" />
  );
  const ground = (fill: string, y = 218) => <rect x="0" y={y} width="400" height={260 - y} fill={fill} />;

  switch (id) {
    case "eiffel":
      return (
        <svg viewBox="0 0 400 260" className="h-full w-full" role="img" aria-hidden>
          {sky("#2b3a67", "#e88ca0")}
          {sun(330, 55, 26, "#ffb3c1")}
          {ground("#1d2a4a")}
          <g stroke="#141428" strokeWidth="7" fill="none" strokeLinecap="round">
            <path d="M200 30 L168 218 M200 30 L232 218" />
            <path d="M182 130 L218 130 M174 175 L226 175" />
            <path d="M168 218 Q200 175 232 218" />
            <path d="M186 92 L214 130 M214 92 L186 130" strokeWidth="4" />
          </g>
          <rect x="196" y="14" width="8" height="20" fill="#141428" />
          <circle cx="200" cy="12" r="5" fill="#ffc93c" />
        </svg>
      );
    case "suez":
      return (
        <svg viewBox="0 0 400 260" className="h-full w-full" role="img" aria-hidden>
          {sky("#8fd8ef", "#fdf0c0")}
          {sun(60, 50, 28)}
          <polygon points="0,150 130,150 95,260 0,260" fill="#e8c476" />
          <polygon points="400,150 270,150 305,260 400,260" fill="#e8c476" />
          <polygon points="130,150 270,150 305,260 95,260" fill="#1f8ac0" />
          <g>
            <polygon points="150,185 250,185 235,205 165,205" fill="#8a3324" />
            <rect x="175" y="160" width="50" height="25" fill="#fff8ee" />
            <rect x="215" y="140" width="10" height="28" fill="#333" />
            <circle cx="220" cy="132" r="8" fill="#ffffff" opacity="0.8" />
            <circle cx="232" cy="122" r="11" fill="#ffffff" opacity="0.6" />
          </g>
        </svg>
      );
    case "wright":
      return (
        <svg viewBox="0 0 400 260" className="h-full w-full" role="img" aria-hidden>
          {sky("#aee3f5", "#fff3d6")}
          {sun(340, 48, 26)}
          {ground("#ecd9a0", 205)}
          <path d="M0 205 Q120 185 240 200 T400 195 L400 260 L0 260 Z" fill="#e3c98a" />
          <g stroke="#6b4f2a" strokeWidth="5" fill="none" strokeLinecap="round">
            <path d="M90 120 L300 100" />
            <path d="M95 150 L295 132" />
            <path d="M120 118 L125 148 M200 110 L202 140 M275 102 L272 133" strokeWidth="4" />
            <path d="M300 100 L345 118 L300 132" />
          </g>
          <ellipse cx="185" cy="140" rx="42" ry="9" fill="#8a6a3b" />
          <circle cx="330" cy="150" r="17" fill="none" stroke="#6b4f2a" strokeWidth="5" />
        </svg>
      );
    case "tut":
      return (
        <svg viewBox="0 0 400 260" className="h-full w-full" role="img" aria-hidden>
          {sky("#f7b267", "#f4845f")}
          {sun(200, 78, 38, "#ffe29a")}
          {ground("#d99a4e", 210)}
          <polygon points="70,215 200,70 330,215" fill="#b97a35" />
          <polygon points="200,70 330,215 200,215" fill="#9c6527" />
          <polygon points="178,215 200,168 222,215" fill="#3a2410" />
          <circle cx="200" cy="196" r="9" fill="#ffc93c" />
          <polygon points="20,215 75,150 130,215" fill="#c98a42" />
        </svg>
      );
    case "worldcup":
      return (
        <svg viewBox="0 0 400 260" className="h-full w-full" role="img" aria-hidden>
          {sky("#3a7bd5", "#a8e063")}
          {ground("#2e9e4f", 190)}
          <ellipse cx="200" cy="200" rx="150" ry="34" fill="#37b258" />
          <ellipse cx="200" cy="200" rx="58" ry="14" fill="none" stroke="#ffffff" strokeWidth="4" />
          <path d="M60 190 L75 95 Q200 60 325 95 L340 190 L300 190 L292 120 Q200 95 108 120 L100 190 Z" fill="#e8e3d5" />
          <g fill="#ff5a5f">
            <circle cx="130" cy="112" r="5" /><circle cx="170" cy="102" r="5" /><circle cx="210" cy="100" r="5" /><circle cx="250" cy="104" r="5" /><circle cx="285" cy="114" r="5" />
          </g>
          <circle cx="200" cy="198" r="17" fill="#ffffff" />
          <polygon points="200,188 209,195 205,206 195,206 191,195" fill="#1d1d35" />
        </svg>
      );
    case "sputnik":
      return (
        <svg viewBox="0 0 400 260" className="h-full w-full" role="img" aria-hidden>
          {sky("#0b1030", "#27356e")}
          <g fill="#ffffff">
            <circle cx="40" cy="40" r="2.5" /><circle cx="120" cy="24" r="2" /><circle cx="300" cy="36" r="2.5" /><circle cx="360" cy="80" r="2" /><circle cx="70" cy="100" r="2" /><circle cx="330" cy="140" r="2" />
          </g>
          <path d="M-40 300 Q200 150 440 300 L440 260 L-40 260 Z" fill="#2f6fd0" />
          <path d="M60 238 Q120 205 185 222 Q140 248 60 238Z" fill="#3fae6a" opacity="0.85" />
          <circle cx="200" cy="105" r="34" fill="#c9d4e8" />
          <circle cx="188" cy="92" r="10" fill="#ffffff" opacity="0.7" />
          <g stroke="#c9d4e8" strokeWidth="4" strokeLinecap="round">
            <path d="M172 128 L110 185 M186 136 L145 198 M214 136 L255 198 M228 128 L290 185" />
          </g>
          <circle cx="200" cy="105" r="52" fill="none" stroke="#ffc93c" strokeWidth="3" strokeDasharray="6 8" opacity="0.8" />
        </svg>
      );
    case "moon":
      return (
        <svg viewBox="0 0 400 260" className="h-full w-full" role="img" aria-hidden>
          {sky("#05051a", "#1a1a3d")}
          <g fill="#ffffff">
            <circle cx="50" cy="36" r="2.5" /><circle cx="150" cy="22" r="2" /><circle cx="255" cy="44" r="2" /><circle cx="355" cy="28" r="2.5" />
          </g>
          <circle cx="330" cy="72" r="30" fill="#3a8dde" />
          <path d="M312 58 Q330 48 344 60 Q332 74 314 70Z" fill="#3fae6a" />
          <path d="M0 200 Q110 168 220 190 T400 185 L400 260 L0 260Z" fill="#b9b9c9" />
          <ellipse cx="90" cy="228" rx="34" ry="8" fill="#9a9ab0" />
          <ellipse cx="300" cy="238" rx="44" ry="9" fill="#9a9ab0" />
          <rect x="196" y="118" width="5" height="72" fill="#e8e8f0" />
          <polygon points="201,118 248,126 201,140" fill="#ff5a5f" />
          <g>
            <circle cx="150" cy="152" r="13" fill="#f2f2f8" />
            <rect x="137" y="164" width="26" height="34" rx="9" fill="#e2e2ee" />
            <rect x="140" y="196" width="9" height="24" fill="#cfcfe0" />
            <rect x="153" y="196" width="9" height="24" fill="#cfcfe0" />
          </g>
        </svg>
      );
    case "berlin":
      return (
        <svg viewBox="0 0 400 260" className="h-full w-full" role="img" aria-hidden>
          {sky("#5b7fb8", "#cfd8ea")}
          {ground("#4a4a5e", 222)}
          <rect x="30" y="120" width="150" height="104" fill="#9aa0ae" />
          <rect x="220" y="120" width="150" height="104" fill="#9aa0ae" />
          <g stroke="#7c8290" strokeWidth="3">
            <path d="M30 152 L180 152 M30 186 L180 186 M220 152 L370 152 M220 186 L370 186" />
          </g>
          <g>
            <circle cx="80" cy="140" r="13" fill="#ff5a5f" />
            <circle cx="130" cy="205" r="11" fill="#ffc93c" />
            <circle cx="275" cy="142" r="12" fill="#00b8a9" />
            <circle cx="330" cy="202" r="13" fill="#7c5cff" />
          </g>
          <polygon points="180,224 205,160 220,224" fill="#6e7482" />
          <g fill="#141428">
            <circle cx="200" cy="104" r="9" />
            <rect x="191" y="112" width="18" height="26" rx="7" />
          </g>
          <path d="M191 118 L168 100 M209 118 L232 100" stroke="#141428" strokeWidth="7" strokeLinecap="round" />
        </svg>
      );
    case "burj":
      return (
        <svg viewBox="0 0 400 260" className="h-full w-full" role="img" aria-hidden>
          {sky("#1d2a5e", "#e88ca0")}
          {sun(70, 200, 30, "#ffb3c1")}
          {ground("#141428", 232)}
          <g fill="#23234a">
            <rect x="20" y="150" width="42" height="84" />
            <rect x="70" y="175" width="34" height="59" />
            <rect x="300" y="160" width="40" height="74" />
            <rect x="345" y="185" width="36" height="49" />
          </g>
          <polygon points="188,234 197,60 200,18 203,60 212,234" fill="#3d4a8a" />
          <polygon points="200,18 203,60 212,234 200,234" fill="#2c3870" />
          <g fill="#ffc93c">
            <circle cx="200" cy="80" r="3" /><circle cx="199" cy="120" r="3" /><circle cx="201" cy="160" r="3" /><circle cx="198" cy="200" r="3" />
            <rect x="32" y="168" width="7" height="7" /><rect x="46" y="190" width="7" height="7" /><rect x="312" y="180" width="7" height="7" /><rect x="325" y="202" width="7" height="7" />
          </g>
        </svg>
      );
    case "olympics":
      return (
        <svg viewBox="0 0 400 260" className="h-full w-full" role="img" aria-hidden>
          {sky("#8fd8ef", "#fdf6d8")}
          {sun(345, 48, 26)}
          {ground("#cbb27a", 222)}
          <polygon points="80,92 200,48 320,92" fill="#e8e0cc" />
          <rect x="80" y="92" width="240" height="14" fill="#d8cdb0" />
          <g fill="#f4ecd8">
            <rect x="95" y="106" width="17" height="96" /><rect x="140" y="106" width="17" height="96" /><rect x="185" y="106" width="17" height="96" /><rect x="230" y="106" width="17" height="96" /><rect x="275" y="106" width="17" height="96" />
          </g>
          <rect x="72" y="202" width="256" height="13" fill="#d8cdb0" />
          <g fill="none" strokeWidth="6">
            <circle cx="150" cy="160" r="17" stroke="#0085c7" />
            <circle cx="200" cy="160" r="17" stroke="#1d1d35" />
            <circle cx="250" cy="160" r="17" stroke="#df0024" />
            <circle cx="175" cy="178" r="17" stroke="#f4c300" />
            <circle cx="225" cy="178" r="17" stroke="#009f3d" />
          </g>
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 400 260" className="h-full w-full" role="img" aria-hidden>
          {sky("#2b3a67", "#e88ca0")}
        </svg>
      );
  }
}

interface RoundResult {
  scene: Scene;
  placeOk: boolean;
  guessedYear: number;
  points: number;
}

type Phase = "setup" | "playing" | "reveal" | "result";
type Mode = "daily" | "free";

export function PlaceGame({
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
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [index, setIndex] = useState(0);
  const [pickedPlace, setPickedPlace] = useState<string | null>(null);
  const [year, setYear] = useState(1950);
  const [results, setResults] = useState<RoundResult[]>([]);

  const total = useMemo(() => results.reduce((s, r) => s + r.points, 0), [results]);
  const pct = Math.round((total / 500) * 100);
  const scene = scenes[index];
  const options = useMemo(
    () => (scene ? seededShuffle(scene.options, `opts:${scene.id}:${mode === "daily" ? today : "free"}`) : []),
    [scene, mode, today],
  );

  const start = (m: Mode) => {
    setMode(m);
    setScenes(seededShuffle(SCENES, m === "daily" ? `place:${today}` : `place-free:${Date.now()}`).slice(0, 5));
    setIndex(0);
    setResults([]);
    setPickedPlace(null);
    setYear(1950);
    setPhase("playing");
  };

  const confirm = () => {
    if (!scene || !pickedPlace) return;
    const placeOk = pickedPlace === scene.placeAr;
    const yearPts = Math.max(0, Math.round(50 - Math.abs(year - scene.year) * 0.8));
    const points = (placeOk ? 50 : 0) + yearPts;
    setResults([...results, { scene, placeOk, guessedYear: year, points }]);
    setPhase("reveal");
  };

  const nextRound = () => {
    if (index >= 4) {
      setPhase("result");
      if (mode === "daily") onDailyDone("place", total);
      else onBest("place", total);
    } else {
      setIndex(index + 1);
      setPickedPlace(null);
      setYear(1950);
      setPhase("playing");
    }
  };

  const last = results[results.length - 1];
  const shareText =
    lang === "ar"
      ? `🗺️ خمّن المكان والسنة\nمجموع نقاطي ${mode === "daily" ? "اليوم" : ""}: ${total} من ٥٠٠ 🏆 ${rankTitle(t, pct)}\nتقدر تخمّن أفضل مني؟ من «مدينتك أذكى؟» — يوميات مبرمج`
      : `🗺️ Guess the Place & Year\nMy total: ${total} / 500 🏆 ${rankTitle(t, pct)}\nCan you guess better? From «Is Your City Smarter?» by Programmer's Diary`;

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-4 px-4 pb-safe">
      <Confetti show={phase === "result" && pct >= 80} />
      <GameHeader t={t} title={t.placeTitle} accent={ACCENT} onBack={onBack} />

      {phase === "setup" && (
        <>
          <p className="text-center text-[var(--dim)]">{t.placeDesc}</p>
          <div className="overflow-hidden rounded-[2rem]">
            <div className="aspect-[400/260]">
              <SceneArt id="eiffel" />
            </div>
          </div>
          <p className="text-center font-bold">{t.placeHow}</p>
          {dailyDoneScore !== null ? (
            <section className="rounded-3xl bg-[var(--panel)] p-5 text-center">
              <p className="font-bold text-[var(--dim)]">{t.playedToday}</p>
              <div className="font-display mt-1 text-6xl font-black" style={{ color: ACCENT }}>
                {dailyDoneScore}
                <span className="text-2xl text-[var(--dim)]"> / 500</span>
              </div>
              <p className="mt-2 text-sm text-[var(--dim)]">{t.newDayTomorrow}</p>
            </section>
          ) : (
            <button
              type="button"
              onClick={() => start("daily")}
              className="font-display min-h-16 rounded-full text-2xl font-black text-[#04211d] active:scale-[0.98]"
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

      {(phase === "playing" || phase === "reveal") && scene && (
        <>
          <div className="flex items-center justify-center gap-1.5" aria-hidden>
            {scenes.map((s, i) => (
              <span
                key={s.id}
                className="h-2.5 rounded-full transition-all"
                style={{
                  width: i === index ? 28 : 10,
                  background: i === index ? ACCENT : i < results.length ? "var(--accent)" : "var(--border)",
                }}
              />
            ))}
          </div>
          <p className="text-center font-bold text-[var(--dim)]">
            {t.roundOf} {index + 1} {t.of} 5 · {mode === "daily" ? t.daily : t.free}
            {results.length > 0 && ` · ${total} ${t.points}`}
          </p>
          <div className="overflow-hidden rounded-[2rem]">
            <div className="aspect-[400/260]">
              <SceneArt id={scene.id} />
            </div>
          </div>
          <p className="rounded-3xl bg-[var(--surface)] p-4 text-center text-lg font-bold leading-relaxed text-[var(--surface-ink)]">
            {lang === "ar" ? scene.clueAr : scene.clueEn}
          </p>

          {phase === "playing" && (
            <>
              <h2 className="font-display text-lg font-extrabold">{t.whereHappened}</h2>
              <div className="grid grid-cols-2 gap-2">
                {options.map(([ar, en]) => (
                  <button
                    key={ar}
                    type="button"
                    onClick={() => setPickedPlace(ar)}
                    aria-pressed={pickedPlace === ar}
                    className={`min-h-13 rounded-2xl px-3 py-3 font-black active:scale-[0.97] ${
                      pickedPlace === ar
                        ? "text-[#04211d]"
                        : "bg-[var(--panel)] text-[var(--text)]"
                    }`}
                    style={pickedPlace === ar ? { background: ACCENT } : undefined}
                  >
                    {lang === "ar" ? ar : en}
                  </button>
                ))}
              </div>
              <div className="rounded-3xl bg-[var(--panel)] p-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-lg font-extrabold">{t.whichYear}</h2>
                  <span className="font-display text-4xl font-black" style={{ color: ACCENT }} dir="ltr">
                    {year}
                  </span>
                </div>
                <input
                  type="range"
                  min={1800}
                  max={2025}
                  step={1}
                  value={year}
                  onChange={(e) => setYear(Number(e.target.value))}
                  aria-label={t.whichYear}
                  className="mt-2 w-full accent-[#00b8a9]"
                  dir="ltr"
                />
                <div className="flex justify-between text-xs font-bold text-[var(--dim)]" dir="ltr">
                  <span>1800</span>
                  <span>2025</span>
                </div>
                <div className="mt-2 flex justify-center gap-2" dir="ltr">
                  {[-10, -1, 1, 10].map((delta) => (
                    <button
                      key={delta}
                      type="button"
                      onClick={() => setYear(Math.min(2025, Math.max(1800, year + delta)))}
                      aria-label={`${delta > 0 ? "+" : ""}${delta}`}
                      className="min-h-10 rounded-full bg-[var(--bg-deep)] px-3.5 font-black active:scale-95"
                    >
                      {delta > 0 ? `+${delta}` : delta}
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={confirm}
                disabled={!pickedPlace}
                className="font-display min-h-14 rounded-full text-xl font-black text-[#04211d] disabled:opacity-40"
                style={{ background: ACCENT }}
              >
                {t.confirmGuess}
              </button>
            </>
          )}

          {phase === "reveal" && last && (
            <>
              <section className="rounded-3xl bg-[var(--panel)] p-5 text-center">
                <div className="font-display text-5xl font-black" style={{ color: ACCENT }}>
                  +{last.points}
                </div>
                <p className="mt-2 font-bold">
                  {t.correctPlace}: {lang === "ar" ? scene.placeAr : scene.placeEn}
                  {last.placeOk ? " ✓" : " ✗"} · {t.correctYear}: <span dir="ltr">{scene.year}</span>
                </p>
                <p className="mt-2 leading-relaxed text-[var(--dim)]">
                  {lang === "ar" ? scene.factAr : scene.factEn}
                </p>
              </section>
              <button
                type="button"
                onClick={nextRound}
                className="font-display min-h-14 rounded-full text-xl font-black text-[#04211d]"
                style={{ background: ACCENT }}
              >
                {index >= 4 ? t.finish : t.next}
              </button>
            </>
          )}
        </>
      )}

      {phase === "result" && (
        <>
          <ScoreHero score={String(total)} suffix=" / 500" rank={rankTitle(t, pct)} accent={ACCENT} />
          <ol className="space-y-2">
            {results.map((r) => (
              <li key={r.scene.id} className="flex items-center gap-3 rounded-3xl bg-[var(--panel)] p-3">
                <div className="h-14 w-20 shrink-0 overflow-hidden rounded-2xl">
                  <SceneArt id={r.scene.id} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-display truncate font-extrabold">
                    {lang === "ar" ? r.scene.placeAr : r.scene.placeEn} · <span dir="ltr">{r.scene.year}</span>
                  </p>
                  <p className="text-sm text-[var(--dim)]">
                    {t.placePoints} {r.placeOk ? "✓" : "✗"} · {t.yearPoints}: <span dir="ltr">{r.guessedYear}</span>
                  </p>
                </div>
                <span className="font-display text-xl font-black" style={{ color: ACCENT }}>
                  {r.points}
                </span>
              </li>
            ))}
          </ol>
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

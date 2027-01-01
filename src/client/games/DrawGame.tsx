import { useEffect, useRef, useState } from "react";
import { rankTitle, strings } from "../i18n";
import { hashSeed, todayKey, type GameId, type Lang } from "../util";
import { Confetti, GameHeader, ScoreHero, ShareButtons } from "../components";

const ACCENT = "#ffc93c";
type Shape = "circle" | "heart";
type Pt = { x: number; y: number };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function scoreCircle(pts: Pt[]): number {
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const radii = pts.map((p) => Math.hypot(p.x - cx, p.y - cy));
  const mean = radii.reduce((s, r) => s + r, 0) / radii.length;
  if (mean < 30) return -1;
  const std = Math.sqrt(radii.reduce((s, r) => s + (r - mean) ** 2, 0) / radii.length);
  const roundness = clamp01(1 - (std / mean) * 2.4);
  // Angular coverage in 36 bins.
  const bins = new Set<number>();
  for (const p of pts) {
    const ang = Math.atan2(p.y - cy, p.x - cx);
    bins.add(Math.floor(((ang + Math.PI) / (2 * Math.PI)) * 36) % 36);
  }
  const coverage = bins.size / 36;
  const first = pts[0] as Pt;
  const lastPt = pts[pts.length - 1] as Pt;
  const gap = Math.hypot(first.x - lastPt.x, first.y - lastPt.y);
  const closure = clamp01(1 - gap / (mean * 1.1));
  return Math.round(100 * (0.55 * roundness + 0.3 * coverage + 0.15 * closure));
}

function heartCurveSamples(): Pt[] {
  const raw: Pt[] = [];
  for (let i = 0; i < 220; i++) {
    const t = (i / 220) * 2 * Math.PI;
    raw.push({
      x: 16 * Math.sin(t) ** 3,
      y: 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t),
    });
  }
  const xs = raw.map((p) => p.x);
  const ys = raw.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const scale = Math.max(maxX - minX, maxY - minY);
  return raw.map((p) => ({
    x: (p.x - (minX + maxX) / 2) / scale,
    y: -((p.y - (minY + maxY) / 2) / scale),
  }));
}

const HEART = heartCurveSamples();

export function scoreHeart(pts: Pt[]): number {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...ys) - Math.min(...ys);
  if (Math.max(w, h) < 60) return -1;
  const scale = Math.max(w, h);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const norm = pts.map((p) => ({ x: (p.x - cx) / scale, y: (p.y - cy) / scale }));
  // Average distance from drawn points to the ideal curve.
  let distSum = 0;
  for (const p of norm) {
    let best = Infinity;
    for (const q of HEART) {
      const d = (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
      if (d < best) best = d;
    }
    distSum += Math.sqrt(best);
  }
  const avgDist = distSum / norm.length;
  const closeness = clamp01(1 - avgDist * 4.2);
  // Coverage: fraction of ideal curve near some drawn point.
  let covered = 0;
  for (const q of HEART) {
    let best = Infinity;
    for (const p of norm) {
      const d = (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
      if (d < best) best = d;
    }
    if (Math.sqrt(best) < 0.09) covered++;
  }
  const coverage = covered / HEART.length;
  return Math.round(100 * (0.6 * closeness + 0.4 * coverage));
}

export function DrawGame({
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
  const dailyShape: Shape = hashSeed(`draw:${today}`) % 2 === 0 ? "circle" : "heart";
  const [shape, setShape] = useState<Shape>(dailyShape);
  const [isDaily, setIsDaily] = useState(dailyDoneScore === null);
  const [score, setScore] = useState<number | null>(null);
  const [tooSmall, setTooSmall] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointsRef = useRef<Pt[]>([]);
  const doneRef = useRef(false);

  const SIZE = 340;

  const setupCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = SIZE * dpr;
    canvas.height = SIZE * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
  };

  useEffect(() => {
    setupCanvas();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    pointsRef.current = [];
    doneRef.current = false;
    setScore(null);
    setTooSmall(false);
  };

  const pos = (e: React.PointerEvent): Pt => {
    const rect = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * SIZE,
      y: ((e.clientY - rect.top) / rect.height) * SIZE,
    };
  };

  const onDown = (e: React.PointerEvent) => {
    if (doneRef.current) return;
    (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
    const p = pos(e);
    pointsRef.current = [p];
    setDrawing(true);
    setTooSmall(false);
    const ctx = canvasRef.current?.getContext("2d");
    if (ctx) {
      ctx.strokeStyle = "#1d1d35";
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
    }
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drawing || doneRef.current) return;
    const p = pos(e);
    const pts = pointsRef.current;
    const prev = pts[pts.length - 1];
    if (prev && Math.hypot(p.x - prev.x, p.y - prev.y) < 2) return;
    pts.push(p);
    const ctx = canvasRef.current?.getContext("2d");
    if (ctx) {
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
  };

  const onUp = () => {
    if (!drawing) return;
    setDrawing(false);
    const pts = pointsRef.current;
    if (pts.length < 12) {
      setTooSmall(true);
      clearCanvas();
      setTooSmall(true);
      return;
    }
    const s = shape === "circle" ? scoreCircle(pts) : scoreHeart(pts);
    if (s < 0) {
      clearCanvas();
      setTooSmall(true);
      return;
    }
    doneRef.current = true;
    setScore(s);
    if (isDaily) onDailyDone("draw", s);
    else onBest("draw", s);
  };

  const pickShape = (s: Shape, daily: boolean) => {
    setShape(s);
    setIsDaily(daily);
    clearCanvas();
  };

  const shapeName = shape === "circle" ? t.drawCircle : t.drawHeart;
  const shareText =
    lang === "ar"
      ? `✏️ ارسمها بضربة واحدة\nرسمت ${shape === "circle" ? "دائرة" : "قلباً"} بكمال ${score ?? 0}٪ 🏆 ${rankTitle(t, score ?? 0)}\nتقدر ترسم أفضل مني؟ من «مدينتك أذكى؟» — يوميات مبرمج`
      : `✏️ Draw It in One Stroke\nI drew a ${shape} with ${score ?? 0}% perfection 🏆 ${rankTitle(t, score ?? 0)}\nCan you draw better? From «Is Your City Smarter?» by Programmer's Diary`;

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-4 px-4 pb-safe">
      <Confetti show={(score ?? 0) >= 85} />
      <GameHeader t={t} title={t.drawTitle} accent={ACCENT} onBack={onBack} />
      <p className="text-center text-[var(--dim)]">{t.drawDesc}</p>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => pickShape(dailyShape, dailyDoneScore === null)}
          aria-pressed={isDaily}
          className={`min-h-12 flex-1 rounded-full px-3 font-black active:scale-[0.98] ${
            isDaily ? "text-[#2a1e00]" : "bg-[var(--panel)]"
          }`}
          style={isDaily ? { background: ACCENT } : undefined}
        >
          {t.todayShape}: {dailyShape === "circle" ? t.drawCircle : t.drawHeart}
          {dailyDoneScore !== null ? ` · ${dailyDoneScore}٪` : ""}
        </button>
        {(["circle", "heart"] as Shape[])
          .filter((s) => s !== dailyShape)
          .map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => pickShape(s, false)}
              aria-pressed={!isDaily && shape === s}
              className={`min-h-12 flex-1 rounded-full px-3 font-black active:scale-[0.98] ${
                !isDaily && shape === s ? "bg-[var(--surface)] text-[var(--surface-ink)]" : "bg-[var(--panel)]"
              }`}
            >
              {t.freePlay}: {s === "circle" ? t.drawCircle : t.drawHeart}
            </button>
          ))}
      </div>

      <p className="text-center font-bold">
        {t.drawHow} <span className="font-display text-xl font-black" style={{ color: ACCENT }}>{shapeName}</span>
      </p>

      <div className="relative mx-auto w-full max-w-[380px]">
        {/* Faint guide shape */}
        <svg viewBox="0 0 340 340" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
          {shape === "circle" ? (
            <circle cx="170" cy="170" r="118" fill="none" stroke="#1d1d35" strokeOpacity="0.14" strokeWidth="4" strokeDasharray="10 12" />
          ) : (
            <path
              d={HEART.map((p, i) => `${i === 0 ? "M" : "L"}${170 + p.x * 250},${170 + p.y * 250}`).join(" ") + " Z"}
              fill="none"
              stroke="#1d1d35"
              strokeOpacity="0.14"
              strokeWidth="4"
              strokeDasharray="10 12"
            />
          )}
        </svg>
        <canvas
          ref={canvasRef}
          width={SIZE}
          height={SIZE}
          role="img"
          aria-label={`${t.drawHere} — ${shapeName}`}
          className="aspect-square w-full touch-none rounded-[2rem] bg-[var(--surface)] shadow-lg"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        />
        {score === null && !drawing && (
          <p className="pointer-events-none absolute inset-x-0 bottom-4 text-center text-sm font-bold text-[#8a7a5c]">
            {t.drawHere}
          </p>
        )}
      </div>

      {tooSmall && <p className="text-center font-bold text-[var(--coral)]">{t.drawTooSmall}</p>}

      {score !== null ? (
        <>
          <ScoreHero score={String(score)} suffix="٪" rank={rankTitle(t, score)} accent={ACCENT} />
          <p className="-mt-2 text-center font-bold text-[var(--dim)]">{t.perfection}</p>
          <ShareButtons t={t} text={shareText} />
          <div className="flex gap-2 pb-2">
            <button
              type="button"
              onClick={clearCanvas}
              className="font-display min-h-13 flex-1 rounded-full px-3 py-3 text-lg font-black text-[#2a1e00]"
              style={{ background: ACCENT }}
            >
              {t.tryAgain}
            </button>
            <button
              type="button"
              onClick={onBack}
              className="font-display min-h-13 flex-1 rounded-full bg-[var(--panel)] px-3 py-3 text-lg font-black"
            >
              {t.back}
            </button>
          </div>
        </>
      ) : (
        <button
          type="button"
          onClick={clearCanvas}
          className="mx-auto min-h-11 rounded-full bg-[var(--panel)] px-6 font-black active:scale-95"
        >
          {t.clear}
        </button>
      )}
    </div>
  );
}

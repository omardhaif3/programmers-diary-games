import { useState, type ReactNode } from "react";
import type { Strings } from "./i18n";

export function GameHeader({
  t,
  title,
  accent,
  onBack,
  right,
}: {
  t: Strings;
  title: string;
  accent: string;
  onBack: () => void;
  right?: ReactNode;
}) {
  return (
    <header className="flex items-center gap-3 pt-safe">
      <button
        type="button"
        onClick={onBack}
        aria-label={t.back}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--panel)] text-xl text-[var(--text)] active:scale-95"
      >
        <span aria-hidden className="rtl:-scale-x-100 inline-block">←</span>
      </button>
      <h1 className="font-display min-w-0 flex-1 truncate text-xl font-black" style={{ color: accent }}>
        {title}
      </h1>
      {right}
    </header>
  );
}

export function ShareButtons({
  t,
  text,
  label,
}: {
  t: Strings;
  text: string;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);
  const encoded = encodeURIComponent(text);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const nativeShare = async () => {
    try {
      await navigator.share({ text });
    } catch {
      /* user dismissed */
    }
  };

  const btn =
    "flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-bold active:scale-95 transition-transform";

  return (
    <div>
      <p className="mb-2 text-center text-sm font-bold text-[var(--dim)]">{label ?? t.share}</p>
      <div className="flex gap-2">
        <button type="button" onClick={copy} className={`${btn} bg-[var(--surface)] text-[var(--surface-ink)]`}>
          {copied ? t.copied : t.copy}
        </button>
        <a
          href={`https://wa.me/?text=${encoded}`}
          target="_blank"
          rel="noreferrer"
          className={`${btn} bg-[#25d366] text-[#0b2e1a]`}
        >
          {t.whatsapp}
        </a>
        <a
          href={`https://www.facebook.com/sharer/sharer.php?quote=${encoded}`}
          target="_blank"
          rel="noreferrer"
          className={`${btn} bg-[#1877f2] text-white`}
        >
          {t.facebook}
        </a>
        {typeof navigator !== "undefined" && "share" in navigator && (
          <button type="button" onClick={nativeShare} className={`${btn} bg-[var(--panel-2)] text-[var(--text)]`}>
            {t.more}
          </button>
        )}
      </div>
    </div>
  );
}

export function Confetti({ show }: { show: boolean }) {
  if (!show) return null;
  const colors = ["#ff5a5f", "#ffc93c", "#00b8a9", "#7c5cff", "#ff8fab", "#4cc9f0"];
  const pieces = Array.from({ length: 42 }, (_, i) => {
    const left = (i * 37) % 100;
    const delay = (i % 14) * 0.12;
    const dur = 2.4 + (i % 7) * 0.35;
    const size = 7 + (i % 4) * 3;
    return (
      <span
        key={i}
        className="confetti-piece"
        style={{
          left: `${left}%`,
          width: size,
          height: size * (i % 3 === 0 ? 0.45 : 1),
          background: colors[i % colors.length],
          borderRadius: i % 2 === 0 ? "50%" : 2,
          animationDelay: `${delay}s`,
          animationDuration: `${dur}s`,
        }}
      />
    );
  });
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {pieces}
    </div>
  );
}

export function ScoreHero({
  score,
  suffix,
  rank,
  accent,
}: {
  score: string;
  suffix?: string;
  rank: string;
  accent: string;
}) {
  return (
    <div className="score-in text-center">
      <div className="font-display text-7xl font-black leading-none" style={{ color: accent }}>
        {score}
        {suffix && <span className="text-4xl">{suffix}</span>}
      </div>
      <div className="font-display mt-2 text-2xl font-extrabold text-[var(--text)]">{rank}</div>
    </div>
  );
}

import { useEffect, useState } from "react";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { strings } from "./i18n";
import {
  loadProgress,
  loadSetting,
  recordBest,
  recordDaily,
  saveSetting,
  todayKey,
  type GameId,
  type Lang,
  type Progress,
} from "./util";
import { ColorGame } from "./games/ColorGame";
import { RareGame } from "./games/RareGame";
import { PlaceGame } from "./games/PlaceGame";
import { DrawGame } from "./games/DrawGame";
import { SmartGame } from "./games/SmartGame";
import { AboutPage } from "./About";
import developerPhoto from "./assets/developer.jpg";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { cityDisplay } from "./games/ColorGame";

function GameIcon({ game }: { game: GameId }) {
  switch (game) {
    case "color":
      return (
        <svg viewBox="0 0 64 64" className="h-14 w-14" aria-hidden>
          <circle cx="24" cy="26" r="15" fill="#ff5a5f" />
          <circle cx="42" cy="24" r="13" fill="#ffc93c" opacity="0.92" />
          <circle cx="33" cy="42" r="14" fill="#00b8a9" opacity="0.92" />
        </svg>
      );
    case "rare":
      return (
        <svg viewBox="0 0 64 64" className="h-14 w-14" aria-hidden>
          <polygon points="32,6 52,26 32,58 12,26" fill="#a78bfa" />
          <polygon points="32,6 42,26 32,58 22,26" fill="#7c5cff" />
          <polygon points="12,26 52,26 42,26 22,26" fill="#c4b5fd" />
        </svg>
      );
    case "place":
      return (
        <svg viewBox="0 0 64 64" className="h-14 w-14" aria-hidden>
          <path d="M32 58 C32 58 12 38 12 24 A20 20 0 1 1 52 24 C52 38 32 58 32 58Z" fill="#00b8a9" />
          <circle cx="32" cy="24" r="10" fill="#fff8ee" />
          <path d="M32 17 L32 24 L38 27" stroke="#1d1d35" strokeWidth="3.5" fill="none" strokeLinecap="round" />
        </svg>
      );
    case "smart":
      return (
        <svg viewBox="0 0 64 64" className="h-14 w-14" aria-hidden>
          <path d="M18 10 L26 10 L26 26 Q26 36 18 36 Q10 36 10 26 L10 10 Z" fill="#ffc93c" transform="translate(6,2)" />
          <rect x="24" y="38" width="16" height="6" fill="#ff8a3c" />
          <rect x="18" y="44" width="28" height="7" rx="3" fill="#ffc93c" />
          <path d="M14 14 Q4 16 8 26 Q11 33 20 32" fill="none" stroke="#ff8a3c" strokeWidth="4" />
          <path d="M50 14 Q60 16 56 26 Q53 33 44 32" fill="none" stroke="#ff8a3c" strokeWidth="4" />
        </svg>
      );
    case "draw":
      return (
        <svg viewBox="0 0 64 64" className="h-14 w-14" aria-hidden>
          <path
            d="M32 54 C14 40 8 29 8 20 A12 12 0 0 1 32 14 A12 12 0 0 1 56 20 C56 29 50 40 32 54Z"
            fill="none"
            stroke="#ffc93c"
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray="200"
          />
          <circle cx="56" cy="20" r="5" fill="#ffc93c" />
        </svg>
      );
  }
}

export function App() {
  const [lang, setLang] = useState<Lang>(() => (loadSetting("lang") === "en" ? "en" : "ar"));
  const [progress, setProgress] = useState<Progress>(() => loadProgress());
  const [challengeCode] = useState<string | undefined>(() => {
    try {
      return new URLSearchParams(window.location.search).get("challenge") ?? undefined;
    } catch {
      return undefined;
    }
  });
  const [screen, setScreen] = useState<GameId | "hub" | "about">(challengeCode ? "smart" : "hub");
  const leaderBoard = useQuery({
    queryKey: ["city-leaderboard", "daily", todayKey()],
    queryFn: () => api.cityLeaderboard({ scope: "daily", dateKey: todayKey(), limit: 1 }),
    retry: false,
    refetchInterval: 15_000,
  });
  const leader = leaderBoard.data?.rows[0];
  const t = strings(lang);
  const today = todayKey();

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.title = t.hubTitle;
  }, [lang, t.hubTitle]);

  const toggleLang = () => {
    const next: Lang = lang === "ar" ? "en" : "ar";
    setLang(next);
    saveSetting("lang", next);
  };

  const onDailyDone = (game: GameId, score: number) =>
    setProgress((p) => recordDaily(p, game, score));
  const onBest = (game: GameId, score: number) => setProgress((p) => recordBest(p, game, score));
  const back = () => setScreen("hub");

  const dailyScore = (game: GameId): number | null => {
    const done = progress.dailyDone[game];
    return done && done.date === today ? done.score : null;
  };

  if (screen === "about") {
    return (
      <div dir={lang === "ar" ? "rtl" : "ltr"} className="min-h-dvh bg-[var(--bg)] text-[var(--text)]">
        <AboutPage lang={lang} onBack={back} />
      </div>
    );
  }

  if (screen !== "hub") {
    const common = {
      lang,
      dailyDoneScore: dailyScore(screen),
      onBack: back,
      onDailyDone,
      onBest,
    };
    return (
      <div dir={lang === "ar" ? "rtl" : "ltr"} className="min-h-dvh bg-[var(--bg)] text-[var(--text)]">
        {screen === "color" && <ColorGame {...common} />}
        {screen === "rare" && <RareGame {...common} />}
        {screen === "place" && <PlaceGame {...common} />}
        {screen === "draw" && <DrawGame {...common} />}
        {screen === "smart" && <SmartGame {...common} initialCode={challengeCode} />}
      </div>
    );
  }

  const cards: {
    id: GameId;
    title: string;
    desc: string;
    accent: string;
    scoreSuffix: string;
  }[] = [
    { id: "color", title: t.colorTitle, desc: t.colorDesc, accent: "#ff5a5f", scoreSuffix: "٪" },
    { id: "rare", title: t.rareTitle, desc: t.rareDesc, accent: "#7c5cff", scoreSuffix: " / 700" },
    { id: "place", title: t.placeTitle, desc: t.placeDesc, accent: "#00b8a9", scoreSuffix: " / 500" },
    { id: "draw", title: t.drawTitle, desc: t.drawDesc, accent: "#ffc93c", scoreSuffix: "٪" },
  ];

  const playedCount = cards.filter((c) => dailyScore(c.id) !== null).length + (dailyScore("smart") !== null ? 1 : 0);

  return (
    <div dir={lang === "ar" ? "rtl" : "ltr"} className="min-h-dvh bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto flex w-full max-w-xl flex-col gap-5 px-4 pb-safe">
        <header className="flex flex-wrap items-center justify-between gap-2 pt-4">
          <button
            type="button"
            onClick={() => setScreen("about")}
            aria-label={`${t.brand} — ${t.aboutTitle}`}
            className="font-display min-h-11 rounded-full bg-[var(--panel)] px-4 font-black text-[var(--accent)] active:scale-95"
          >
            {t.brand}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setScreen("about")}
              aria-label={t.aboutTitle}
              className="font-display flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--panel)] px-3.5 font-black active:scale-95"
            >
              <img src={developerPhoto} alt="" className="h-6 w-6 rounded-full object-cover object-[50%_20%]" />
              {t.aboutTitle}
            </button>
            {progress.streak > 0 && (
              <span
                className="font-display rounded-full bg-[var(--panel)] px-4 py-2 font-black"
                aria-label={`${t.streakLabel}: ${progress.streak}`}
              >
                <span aria-hidden>🔥</span> {progress.streak} {t.streak}
              </span>
            )}
            <button
              type="button"
              onClick={toggleLang}
              aria-label={lang === "ar" ? "Switch to English" : "التبديل إلى العربية"}
              className="font-display min-h-11 rounded-full bg-[var(--panel)] px-4 font-black active:scale-95"
            >
              {lang === "ar" ? "EN" : "عربي"}
            </button>
          </div>
        </header>

        <div className="text-center">
          <h1 className="font-display text-4xl font-black leading-tight">
            {lang === "ar" ? (
              <>
                مدينتك <span className="text-[var(--accent)]">أذكى؟</span>
              </>
            ) : (
              <>
                Is Your City <span className="text-[var(--accent)]">Smarter?</span>
              </>
            )}
          </h1>
          <p className="mt-2 text-[var(--dim)]">{t.hubSub}</p>
          <div className="mt-3 flex items-center justify-center gap-1.5" aria-hidden>
            <span
              className="h-2.5 w-8 rounded-full"
              style={{ background: dailyScore("smart") !== null ? "#ffc93c" : "var(--border)" }}
            />
            {cards.map((c) => (
              <span
                key={c.id}
                className="h-2.5 w-8 rounded-full"
                style={{ background: dailyScore(c.id) !== null ? c.accent : "var(--border)" }}
              />
            ))}
          </div>
          <p className="mt-1.5 text-sm font-bold text-[var(--dim)]">
            {playedCount}/5 · {t.daily}
          </p>
        </div>

        <div className="flex flex-col gap-3 pb-4">
          {(() => {
            const done = dailyScore("smart");
            const best = progress.best.smart;
            return (
              <button
                type="button"
                onClick={() => setScreen("smart")}
                aria-label={`${t.smartTitle} — ${done !== null ? `${t.todayScore}: ${done}` : t.playDaily}`}
                className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-[#ffc93c] via-[#ff9a3c] to-[#ff5a5f] p-6 text-start text-[#2a1e00] shadow-xl transition-transform active:scale-[0.98]"
              >
                <span className="absolute -top-6 end-4 text-[7rem] leading-none opacity-20" aria-hidden>🏆</span>
                <span className="rounded-full bg-[#2a1e00] px-3 py-1 text-xs font-black text-[#ffc93c]">
                  {t.flagship}
                </span>
                <span className="font-display mt-3 block text-4xl font-black leading-tight">{t.smartTitle}</span>
                <span className="mt-1 block max-w-[85%] font-bold leading-relaxed">{t.smartDesc}</span>
                {leader && (
                  <span className="mt-2 block font-black">
                    👑 {t.leadingCity} {t.boardDaily}: {cityDisplay(leader.city, lang)} · {leader.points} {t.totalPointsLabel} · ✓ {leader.correct} {t.correctAnswers}
                  </span>
                )}
                <span className="mt-4 flex flex-wrap gap-1.5">
                  {done !== null ? (
                    <span className="rounded-full bg-[#2a1e00] px-4 py-1.5 font-black text-white">
                      {t.todayScore}: {done} {t.points} ✓
                    </span>
                  ) : (
                    <span className="rounded-full bg-[#2a1e00] px-4 py-1.5 font-black text-white">{t.battleStart}</span>
                  )}
                  {best !== undefined && (
                    <span className="rounded-full bg-white/40 px-3 py-1.5 text-sm font-black">
                      {t.best}: {best}
                    </span>
                  )}
                </span>
              </button>
            );
          })()}

          {cards.map((card) => {
            const done = dailyScore(card.id);
            const best = progress.best[card.id];
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => setScreen(card.id)}
                aria-label={`${card.title} — ${done !== null ? `${t.todayScore}: ${done}${card.scoreSuffix}` : t.playDaily}`}
                className="group flex items-center gap-4 rounded-[2rem] bg-[var(--panel)] p-5 text-start shadow-lg transition-transform active:scale-[0.98]"
                style={{ boxShadow: `inset 0 0 0 2px ${card.accent}33, 0 14px 30px rgba(0,0,0,0.3)` }}
              >
                <span
                  className="flex h-20 w-20 shrink-0 items-center justify-center rounded-[1.6rem]"
                  style={{ background: `${card.accent}22` }}
                >
                  <GameIcon game={card.id} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="font-display block text-2xl font-black leading-tight">{card.title}</span>
                  <span className="mt-1 block text-sm leading-relaxed text-[var(--dim)]">{card.desc}</span>
                  <span className="mt-2 flex flex-wrap gap-1.5">
                    {done !== null ? (
                      <span
                        className="rounded-full px-3 py-1 text-sm font-black text-[#141428]"
                        style={{ background: card.accent }}
                      >
                        {t.todayScore}: {done}
                        {card.scoreSuffix} ✓
                      </span>
                    ) : (
                      <span
                        className="rounded-full px-3 py-1 text-sm font-black text-[#141428]"
                        style={{ background: card.accent }}
                      >
                        {t.playDaily}
                      </span>
                    )}
                    {best !== undefined && (
                      <span className="rounded-full bg-[var(--bg-deep)] px-3 py-1 text-sm font-bold text-[var(--dim)]">
                        {t.best}: {best}
                        {card.scoreSuffix}
                      </span>
                    )}
                  </span>
                </span>
                <span aria-hidden className="shrink-0 text-2xl text-[var(--dim)] rtl:-scale-x-100">
                  ›
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setScreen("about")}
          aria-label={`${t.aboutTitle} — ${t.aboutName}`}
          className="flex items-center gap-4 rounded-[2rem] bg-[var(--panel)] p-4 text-start shadow-lg transition-transform active:scale-[0.98]"
          style={{ boxShadow: "inset 0 0 0 2px #ffc93c33, 0 14px 30px rgba(0,0,0,0.3)" }}
        >
          <img
            src={developerPhoto}
            alt={t.aboutName}
            className="h-16 w-16 shrink-0 rounded-full object-cover object-[50%_20%]"
            style={{ boxShadow: "0 0 0 3px var(--accent)" }}
          />
          <span className="min-w-0 flex-1">
            <span className="text-xs font-black text-[var(--accent)]">{t.aboutTitle}</span>
            <span className="font-display block truncate text-xl font-black leading-tight">{t.aboutName}</span>
            <span className="block truncate text-sm font-bold text-[var(--dim)]">{t.aboutRole}</span>
          </span>
          <span aria-hidden className="shrink-0 text-2xl text-[var(--dim)] rtl:-scale-x-100">
            ›
          </span>
        </button>

        <footer className="pb-4 text-center text-sm font-bold text-[var(--dim)]">
          {t.platform} · {t.brand} · {t.newDayTomorrow}
        </footer>
      </main>
    </div>
  );
}

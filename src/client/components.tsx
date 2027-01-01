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

import {
  cityById,
  cityDisplay,
  countryByCode,
  flagEmoji,
  searchCities,
  searchCountries,
} from "./places";
import { loadSetting, saveSetting, type Lang } from "./util";

/**
 * Country-first city picker: pick a country (searchable, all countries),
 * then its cities appear (searchable); a custom city can always be typed.
 * Persists `country` + `city` settings and reports the chosen city key.
 */
export function CountryCityPicker({
  lang,
  t,
  cityKey,
  onPick,
}: {
  lang: Lang;
  t: Strings;
  cityKey: string;
  onPick: (cityKey: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [country, setCountry] = useState<string>(
    () => loadSetting("country") ?? cityById(cityKey)?.cc ?? "SA",
  );
  const [countryQuery, setCountryQuery] = useState("");
  const [cityQuery, setCityQuery] = useState("");
  const [customCity, setCustomCity] = useState("");

  const countryInfo = countryByCode(country);
  // Header always shows the chosen city's real country, even while the
  // player is still browsing another country's city list.
  const headerCountry = countryByCode(cityById(cityKey)?.cc ?? country);
  const countries = searchCountries(countryQuery);
  const cities = searchCities(country, cityQuery);

  const pickCountry = (code: string) => {
    setCountry(code);
    saveSetting("country", code);
    setCountryQuery("");
    setCityQuery("");
  };
  const pickCity = (key: string) => {
    saveSetting("country", country);
    saveSetting("city", key);
    onPick(key);
    setOpen(false);
    setCityQuery("");
  };

  const chip = (active: boolean) =>
    `min-h-10 rounded-full px-3.5 font-bold active:scale-95 ${
      active ? "bg-[var(--accent)] text-[var(--on-accent)]" : "bg-[var(--bg-deep)] text-[var(--text)]"
    }`;
  const inputCls =
    "min-h-11 w-full rounded-2xl bg-[var(--bg-deep)] px-4 text-[var(--text)] outline-none placeholder:text-[var(--dim)] focus:ring-2 focus:ring-[var(--accent)]";

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-bold text-[var(--dim)]">
          🌍 {t.yourCountry} · 📍 {t.yourCity}
        </span>
        <span className="font-display text-xl font-black">
          {headerCountry ? `${flagEmoji(headerCountry.code)} ` : ""}
          {headerCountry ? (lang === "ar" ? headerCountry.ar : headerCountry.en) : ""} ·{" "}
          {cityDisplay(cityKey, lang)}
        </span>
      </div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="mt-3 min-h-11 w-full rounded-full bg-[var(--panel-2)] px-4 font-bold active:scale-[0.98]"
      >
        {t.changeCity}
      </button>
      {open && (
        <div className="mt-4">
          <p className="font-black">
            1️⃣ {t.pickCountry}{" "}
            <span className="text-sm font-bold text-[var(--dim)]">
              ({countries.length} {t.countriesCount})
            </span>
          </p>
          <input
            aria-label={t.searchCountry}
            value={countryQuery}
            onChange={(e) => setCountryQuery(e.target.value)}
            placeholder={t.searchCountry}
            className={`${inputCls} mt-2`}
          />
          <div className="mt-2 flex max-h-44 flex-wrap gap-1.5 overflow-y-auto pe-1">
            {countries.map((c) => (
              <button
                key={c.code}
                type="button"
                onClick={() => pickCountry(c.code)}
                aria-pressed={country === c.code}
                className={chip(country === c.code)}
              >
                {flagEmoji(c.code)} {lang === "ar" ? c.ar : c.en}
              </button>
            ))}
            {countries.length === 0 && <p className="py-2 text-sm text-[var(--dim)]">{t.noResults}</p>}
          </div>

          <p className="mt-4 font-black">
            2️⃣ {t.pickCity}
            {countryInfo ? ` — ${lang === "ar" ? countryInfo.ar : countryInfo.en}` : ""}{" "}
            <span className="text-sm font-bold text-[var(--dim)]">
              ({cities.length} {t.citiesCount})
            </span>
          </p>
          <input
            aria-label={t.searchCity}
            value={cityQuery}
            onChange={(e) => setCityQuery(e.target.value)}
            placeholder={t.searchCity}
            className={`${inputCls} mt-2`}
          />
          <div className="mt-2 flex max-h-52 flex-wrap gap-1.5 overflow-y-auto pe-1">
            {cities.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => pickCity(c.id)}
                aria-pressed={cityKey === c.id}
                className={chip(cityKey === c.id)}
              >
                {lang === "ar" ? c.ar : c.en}
              </button>
            ))}
            {cities.length === 0 && <p className="py-2 text-sm text-[var(--dim)]">{t.noResults}</p>}
          </div>

          <div className="mt-3 flex gap-2">
            <input
              aria-label={t.customCity}
              maxLength={60}
              value={customCity}
              onChange={(e) => setCustomCity(e.target.value)}
              placeholder={t.customCity}
              className={`${inputCls} min-w-0 flex-1`}
            />
            <button
              type="button"
              disabled={!customCity.trim()}
              onClick={() => {
                pickCity(customCity.trim());
                setCustomCity("");
              }}
              className="min-h-11 shrink-0 rounded-full bg-[var(--teal)] px-4 font-black text-[#04211d] disabled:opacity-40"
            >
              {t.useCity}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

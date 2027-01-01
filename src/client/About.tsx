import type { Lang } from "./util";
import { strings } from "./i18n";
import { GameHeader } from "./components";
import developerPhoto from "./assets/developer.jpg";

const PROFILE_URL = "https://dhaifallah-five.vercel.app/";

const SKILLS = [
  "C#",
  ".NET Core",
  "ASP.NET",
  "SQL Server",
  "Angular",
  "ERP",
  "POS",
  "AI / LLM",
];

function InstagramIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.2" cy="6.8" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function FacebookIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden>
      <path d="M14 8h2.5V4.5H14A4.5 4.5 0 0 0 9.5 9v2H7v3.5h2.5V21H13v-6.5h2.5l.5-3.5h-3V9a1 1 0 0 1 1-1Z" />
    </svg>
  );
}

function GithubIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden>
      <path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.9 1.53 2.34 1.09 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.56-1.11-4.56-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.03a9.56 9.56 0 0 1 5 0c1.91-1.3 2.75-1.03 2.75-1.03.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.68-4.57 4.93.36.31.68.92.68 1.85V21c0 .27.18.58.69.48A10 10 0 0 0 12 2Z" />
    </svg>
  );
}

function LinkedinIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden>
      <path d="M4.98 3.5A2.5 2.5 0 1 1 5 8.5a2.5 2.5 0 0 1-.02-5ZM3 9.5h4V21H3zM9 9.5h3.8v1.6h.05c.53-1 1.83-2.06 3.77-2.06 4.03 0 4.78 2.65 4.78 6.1V21h-4v-5.1c0-1.22-.02-2.78-1.7-2.78-1.7 0-1.96 1.32-1.96 2.69V21H9z" />
    </svg>
  );
}

function MailIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="m4 7 8 6 8-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function AboutPage({ lang, onBack }: { lang: Lang; onBack: () => void }) {
  const t = strings(lang);

  const links = [
    {
      label: t.aboutInstagram,
      handle: "@dh_3_f",
      href: "https://instagram.com/dh_3_f",
      icon: <InstagramIcon />,
      bg: "linear-gradient(135deg,#f9ce34,#ee2a7b 55%,#6228d7)",
      fg: "#ffffff",
    },
    {
      label: t.aboutFacebook,
      handle: "dhaif.omar",
      href: "https://facebook.com/dhaif.omar",
      icon: <FacebookIcon />,
      bg: "#1877f2",
      fg: "#ffffff",
    },
    {
      label: t.aboutGithub,
      handle: "omardhaif3",
      href: "https://github.com/omardhaif3",
      icon: <GithubIcon />,
      bg: "#24292f",
      fg: "#ffffff",
    },
    {
      label: t.aboutLinkedin,
      handle: "dhaif-omar",
      href: "https://www.linkedin.com/in/dhaif-omar/",
      icon: <LinkedinIcon />,
      bg: "#0a66c2",
      fg: "#ffffff",
    },
    {
      label: t.aboutEmail,
      handle: "omardhaif3@gmail.com",
      href: "mailto:omardhaif3@gmail.com",
      icon: <MailIcon />,
      bg: "var(--panel-2)",
      fg: "var(--accent)",
    },
  ];

  const facts = [
    { label: t.aboutExperience, value: t.aboutExperienceVal, sub: t.aboutExperienceSub },
    { label: t.aboutDegree, value: t.aboutDegreeVal, sub: t.aboutDegreeSub },
    { label: t.aboutLocation, value: t.aboutLocationVal, sub: t.aboutLocationSub },
  ];

  const services = [t.aboutService1, t.aboutService2, t.aboutService3, t.aboutService4];

  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-5 px-4 pb-safe">
      <GameHeader t={t} title={t.aboutTitle} accent="var(--accent)" onBack={onBack} />

      {/* Hero card */}
      <section className="overflow-hidden rounded-[2rem] bg-[var(--panel)] shadow-xl">
        <div className="relative">
          <img
            src={developerPhoto}
            alt={t.aboutName}
            className="h-80 w-full object-cover object-[50%_18%]"
          />
          <div
            aria-hidden
            className="absolute inset-x-0 bottom-0 h-32"
            style={{ background: "linear-gradient(to top, var(--panel), transparent)" }}
          />
          <span className="font-display absolute top-4 start-4 rounded-full bg-[#2a1e00]/85 px-3 py-1 text-xs font-black text-[#ffc93c]">
            {t.brand}
          </span>
        </div>
        <div className="px-6 pb-6 text-center">
          <h2 className="font-display -mt-6 text-4xl font-black leading-tight">{t.aboutName}</h2>
          <p className="font-display mt-1 text-lg font-extrabold text-[var(--accent)]">{t.aboutRole}</p>
          <p className="mt-1 text-sm font-bold text-[var(--dim)]" dir={lang === "ar" ? "rtl" : "ltr"}>
            {t.aboutRoleSub}
          </p>
          <p className="mt-4 leading-relaxed text-[var(--text)]">{t.aboutBio}</p>
          <p className="mt-3 leading-relaxed text-[var(--dim)]">{t.aboutBrandNote}</p>

          <a
            href={PROFILE_URL}
            target="_blank"
            rel="noreferrer"
            aria-label={`${t.aboutProfileBtn} — ${t.aboutProfileHint}`}
            className="font-display mt-5 flex min-h-14 flex-col items-center justify-center rounded-full bg-gradient-to-l from-[#ffc93c] via-[#ff9a3c] to-[#ff5a5f] px-6 py-2 text-lg font-black text-[#2a1e00] shadow-lg transition-transform active:scale-[0.98]"
          >
            <span>🌐 {t.aboutProfileBtn}</span>
            <span className="text-xs font-bold opacity-75" dir="ltr">
              {t.aboutProfileHint}
            </span>
          </a>
        </div>
      </section>

      {/* Facts */}
      <section className="grid grid-cols-3 gap-3" aria-label={t.aboutTitle}>
        {facts.map((f) => (
          <div key={f.label} className="rounded-[1.6rem] bg-[var(--panel)] px-3 py-4 text-center shadow-lg">
            <p className="text-xs font-black text-[var(--dim)]">{f.label}</p>
            <p className="font-display mt-1 text-xl font-black leading-tight text-[var(--accent)]">{f.value}</p>
            <p className="mt-1 text-xs leading-snug text-[var(--dim)]">{f.sub}</p>
          </div>
        ))}
      </section>

      {/* Skills */}
      <section className="rounded-[2rem] bg-[var(--panel)] p-6 shadow-lg">
        <h3 className="font-display text-xl font-black">{t.aboutSkills}</h3>
        <div className="mt-3 flex flex-wrap gap-2" dir="ltr">
          {SKILLS.map((s) => (
            <span
              key={s}
              className="rounded-full bg-[var(--bg-deep)] px-4 py-1.5 font-black text-[var(--text)]"
              style={{ boxShadow: "inset 0 0 0 2px var(--border)" }}
            >
              {s}
            </span>
          ))}
        </div>
        <h3 className="font-display mt-6 text-xl font-black">{t.aboutServices}</h3>
        <ul className="mt-3 flex flex-col gap-2.5">
          {services.map((s) => (
            <li key={s} className="flex items-start gap-2.5 leading-relaxed">
              <span aria-hidden className="mt-0.5 shrink-0 text-[var(--teal)]">
                ✓
              </span>
              <span>{s}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* Social links */}
      <section className="rounded-[2rem] bg-[var(--panel)] p-6 shadow-lg">
        <h3 className="font-display text-xl font-black">{t.aboutFollow}</h3>
        <div className="mt-4 flex flex-col gap-2.5">
          {links.map((l) => (
            <a
              key={l.href}
              href={l.href}
              target={l.href.startsWith("mailto:") ? undefined : "_blank"}
              rel="noreferrer"
              aria-label={`${l.label}: ${l.handle}`}
              className="flex min-h-14 items-center gap-3.5 rounded-[1.4rem] bg-[var(--bg-deep)] px-4 py-2.5 transition-transform active:scale-[0.98]"
            >
              <span
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
                style={{ background: l.bg, color: l.fg }}
              >
                {l.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className="font-display block font-black leading-tight">{l.label}</span>
                <span className="block truncate text-sm font-bold text-[var(--dim)]" dir="ltr" style={{ textAlign: lang === "ar" ? "right" : "left" }}>
                  {l.handle}
                </span>
              </span>
              <span aria-hidden className="shrink-0 text-xl text-[var(--dim)] rtl:-scale-x-100">
                ›
              </span>
            </a>
          ))}
        </div>
      </section>

      <div className="pb-4 text-center">
        <p className="text-sm font-bold text-[var(--dim)]">🎮 {t.aboutMadeWith}</p>
        <button
          type="button"
          onClick={onBack}
          className="font-display mt-3 min-h-12 rounded-full bg-[var(--accent)] px-8 font-black text-[var(--on-accent)] active:scale-95"
        >
          {t.aboutPlay}
        </button>
      </div>
    </main>
  );
}

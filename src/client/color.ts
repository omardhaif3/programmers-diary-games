// Paint mixing + color-difference engine for «طابق لون مدينتك».
//
// Mixing model: each paint is a 7-band reflectance spectrum; dabs are
// combined with the Kubelka–Munk relation (K/S mixing, weighted by each
// pigment's scattering strength), which behaves like real paint —
// blue + yellow makes green, red + white makes pink, black darkens fast.
// The mixed spectrum is then projected to sRGB for display.
//
// Scoring: CIEDE2000 ΔE between target and mix, mapped to a friendly %.

export type PaintId =
  | "white"
  | "black"
  | "red"
  | "orange"
  | "yellow"
  | "green"
  | "teal"
  | "blue"
  | "purple"
  | "pink"
  | "brown"
  | "gray";

export interface Paint {
  id: PaintId;
  nameAr: string;
  nameEn: string;
  /** Reflectance at ~400,450,500,550,600,650,700 nm. */
  spectrum: number[];
  /** Scattering strength: white lightens strongly, black is toned down. */
  scatter: number;
}

export const PAINTS: Paint[] = [
  { id: "white", nameAr: "أبيض", nameEn: "White", spectrum: [0.95, 0.95, 0.95, 0.95, 0.95, 0.95, 0.95], scatter: 2.5 },
  { id: "black", nameAr: "أسود", nameEn: "Black", spectrum: [0.03, 0.03, 0.03, 0.03, 0.03, 0.03, 0.03], scatter: 0.35 },
  { id: "red", nameAr: "أحمر", nameEn: "Red", spectrum: [0.3, 0.06, 0.03, 0.05, 0.28, 0.92, 0.95], scatter: 1 },
  { id: "orange", nameAr: "برتقالي", nameEn: "Orange", spectrum: [0.02, 0.02, 0.05, 0.25, 0.92, 0.95, 0.92], scatter: 1.1 },
  { id: "yellow", nameAr: "أصفر", nameEn: "Yellow", spectrum: [0.02, 0.03, 0.3, 0.92, 0.95, 0.92, 0.9], scatter: 1.2 },
  { id: "green", nameAr: "أخضر", nameEn: "Green", spectrum: [0.02, 0.08, 0.45, 0.75, 0.25, 0.04, 0.03], scatter: 1 },
  { id: "teal", nameAr: "فيروزي", nameEn: "Teal", spectrum: [0.05, 0.45, 0.85, 0.55, 0.06, 0.02, 0.02], scatter: 1 },
  { id: "blue", nameAr: "أزرق", nameEn: "Blue", spectrum: [0.3, 0.85, 0.45, 0.22, 0.04, 0.15, 0.22], scatter: 1 },
  { id: "purple", nameAr: "بنفسجي", nameEn: "Purple", spectrum: [0.65, 0.55, 0.08, 0.04, 0.1, 0.3, 0.35], scatter: 1 },
  { id: "pink", nameAr: "وردي", nameEn: "Pink", spectrum: [0.45, 0.25, 0.05, 0.08, 0.45, 0.92, 0.95], scatter: 1.1 },
  { id: "brown", nameAr: "بني", nameEn: "Brown", spectrum: [0.015, 0.02, 0.04, 0.1, 0.18, 0.3, 0.34], scatter: 0.9 },
  { id: "gray", nameAr: "رمادي", nameEn: "Gray", spectrum: [0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3], scatter: 1.4 },
];

export const paintById = (id: PaintId): Paint =>
  PAINTS.find((p) => p.id === id) ?? (PAINTS[0] as Paint);

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Project a 7-band reflectance spectrum to display sRGB (0-255). */
export function spectrumToRgb(s: number[]): Rgb {
  const [b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0] = s;
  const lin = {
    r: 0.09 * b0 + 0.135 * b4 + 0.54 * b5 + 0.45 * b6,
    g: 0.25 * b2 + 0.75 * b3 + 0.22 * b4,
    b: 0.28 * b0 + 0.68 * b1 + 0.26 * b2,
  };
  const enc = (v: number) => Math.round(255 * Math.pow(clamp01(v), 0.6));
  return { r: enc(lin.r), g: enc(lin.g), b: enc(lin.b) };
}

/** Mix a list of dabs (paint ids, repeats = more of that paint) into a color. */
export function mixPaints(dabs: PaintId[]): Rgb {
  if (dabs.length === 0) return { r: 255, g: 248, b: 238 };
  const bands = 7;
  const ksSum = new Array<number>(bands).fill(0);
  let scatterSum = 0;
  for (const id of dabs) {
    const paint = paintById(id);
    scatterSum += paint.scatter;
    for (let i = 0; i < bands; i++) {
      const refl = Math.max(0.001, paint.spectrum[i] ?? 0.001);
      const ks = ((1 - refl) * (1 - refl)) / (2 * refl);
      ksSum[i] = (ksSum[i] ?? 0) + paint.scatter * ks;
    }
  }
  const mixed = ksSum.map((sum) => {
    const ks = sum / scatterSum;
    return 1 + ks - Math.sqrt(ks * ks + 2 * ks);
  });
  return spectrumToRgb(mixed);
}

export const rgbCss = (c: Rgb) => `rgb(${c.r}, ${c.g}, ${c.b})`;

// ---- CIE Lab + CIEDE2000 ----

function rgbToLab(c: Rgb): [number, number, number] {
  const lin = (v: number) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  const r = lin(c.r);
  const g = lin(c.g);
  const b = lin(c.b);
  // sRGB D65
  const x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047;
  const y = r * 0.2126 + g * 0.7152 + b * 0.0722;
  const z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function deltaE(a: Rgb, b: Rgb): number {
  const [l1, a1, b1] = rgbToLab(a);
  const [l2, a2, b2] = rgbToLab(b);
  const rad = Math.PI / 180;
  const c1 = Math.hypot(a1, b1);
  const c2 = Math.hypot(a2, b2);
  const cAvg = (c1 + c2) / 2;
  const g = 0.5 * (1 - Math.sqrt(Math.pow(cAvg, 7) / (Math.pow(cAvg, 7) + Math.pow(25, 7))));
  const a1p = a1 * (1 + g);
  const a2p = a2 * (1 + g);
  const c1p = Math.hypot(a1p, b1);
  const c2p = Math.hypot(a2p, b2);
  const hue = (ap: number, bb: number) => {
    if (ap === 0 && bb === 0) return 0;
    const h = Math.atan2(bb, ap) / rad;
    return h >= 0 ? h : h + 360;
  };
  const h1p = hue(a1p, b1);
  const h2p = hue(a2p, b2);
  const dLp = l2 - l1;
  const dCp = c2p - c1p;
  let dhp = 0;
  if (c1p * c2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(c1p * c2p) * Math.sin((dhp / 2) * rad);
  const lAvg = (l1 + l2) / 2;
  const cAvgP = (c1p + c2p) / 2;
  let hAvgP: number;
  if (c1p * c2p === 0) hAvgP = h1p + h2p;
  else if (Math.abs(h1p - h2p) <= 180) hAvgP = (h1p + h2p) / 2;
  else hAvgP = (h1p + h2p + 360) / 2;
  if (hAvgP >= 360) hAvgP -= 360;
  const t =
    1 -
    0.17 * Math.cos((hAvgP - 30) * rad) +
    0.24 * Math.cos(2 * hAvgP * rad) +
    0.32 * Math.cos((3 * hAvgP + 6) * rad) -
    0.2 * Math.cos((4 * hAvgP - 63) * rad);
  const dTheta = 30 * Math.exp(-Math.pow((hAvgP - 275) / 25, 2));
  const rc = 2 * Math.sqrt(Math.pow(cAvgP, 7) / (Math.pow(cAvgP, 7) + Math.pow(25, 7)));
  const sl = 1 + (0.015 * Math.pow(lAvg - 50, 2)) / Math.sqrt(20 + Math.pow(lAvg - 50, 2));
  const sc = 1 + 0.045 * cAvgP;
  const sh = 1 + 0.015 * cAvgP * t;
  const rt = -Math.sin(2 * dTheta * rad) * rc;
  return Math.sqrt(
    Math.pow(dLp / sl, 2) +
      Math.pow(dCp / sc, 2) +
      Math.pow(dHp / sh, 2) +
      rt * (dCp / sc) * (dHp / sh),
  );
}

/** Friendly match percentage: exact = 100, near miss still feels rewarding. */
export function matchScore(target: Rgb, mix: Rgb): number {
  const d = deltaE(target, mix);
  return Math.max(0, Math.min(100, Math.round(100 - d * 1.7)));
}

// ---- Deterministic daily recipe ----

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CHROMATIC: PaintId[] = ["red", "orange", "yellow", "green", "teal", "blue", "purple", "pink", "brown"];

/**
 * A hidden recipe of palette dabs that defines the target color, so a
 * perfect 100% is always reachable by mixing the same proportions.
 */
export function recipeForSeed(seedKey: string): PaintId[] {
  const rand = mulberry32(hashSeed(seedKey));
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rand() * arr.length)] as T;
  const recipe: PaintId[] = [];
  const base = pick(CHROMATIC);
  const baseCount = 2 + Math.floor(rand() * 3); // 2-4
  for (let i = 0; i < baseCount; i++) recipe.push(base);
  // Always a second pigment, so no day is a single pure pot color.
  let second = pick(CHROMATIC);
  while (second === base) second = pick(CHROMATIC);
  const secondCount = 1 + Math.floor(rand() * 2); // 1-2
  for (let i = 0; i < secondCount; i++) recipe.push(second);
  const tone = rand();
  if (tone < 0.45) {
    const whites = 1 + Math.floor(rand() * 3); // 1-3 lighten
    for (let i = 0; i < whites; i++) recipe.push("white");
  } else if (tone < 0.65) {
    recipe.push("black"); // darken
  } else if (tone < 0.8) {
    recipe.push("gray"); // mute
  }
  return recipe;
}

export function todayKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

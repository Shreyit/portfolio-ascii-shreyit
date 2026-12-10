// Pure helpers for the card deck: item -> face mapping, fan layout and a
// seeded shuffle. Shared by the server list and the client deck, so nothing
// here may touch the DOM.
import type { Achievement, Certification, Project } from "@/content/schema";

export type DeckKind = "project" | "achievement" | "certificate";
export type DeckFilter = DeckKind | "all";

export const FILTERS: { id: DeckFilter; label: string }[] = [
  { id: "project", label: "projects" },
  { id: "achievement", label: "achievements" },
  { id: "certificate", label: "certificates" },
  { id: "all", label: "all" },
];

/** The tarot-style name printed on the band at the foot of each face. */
export const ARCHETYPE: Record<DeckKind, string> = {
  project: "THE MAKER",
  achievement: "THE CROWN",
  certificate: "THE SEAL",
};

export const TONES = [
  "amber",
  "teal",
  "sky",
  "lime",
  "rose",
  "violet",
  "coral",
] as const;
export type DeckTone = (typeof TONES)[number];

export interface KeyNumber {
  value: string;
  label: string;
}

interface FaceBase {
  id: string;
  /** Roman numeral, fixed per item (position in the full deck). */
  numeral: string;
  tone: DeckTone;
  title: string;
}

export interface ProjectFace extends FaceBase {
  kind: "project";
  tagline: string | null;
  numbers: KeyNumber[];
  stack: string[];
  links: { label: string; href: string }[];
  image: { src: string; alt: string } | null;
}

export interface AchievementFace extends FaceBase {
  kind: "achievement";
  result: string;
  event: string;
  organiser: string;
  project: string | null;
  /** First line of the write-up, if any. */
  note: string | null;
  when: string;
}

export interface CertificateFace extends FaceBase {
  kind: "certificate";
  issuer: string;
  when: string;
}

export type DeckCard = ProjectFace | AchievementFace | CertificateFace;

const ROMAN: [number, string][] = [
  [1000, "M"],
  [900, "CM"],
  [500, "D"],
  [400, "CD"],
  [100, "C"],
  [90, "XC"],
  [50, "L"],
  [40, "XL"],
  [10, "X"],
  [9, "IX"],
  [5, "V"],
  [4, "IV"],
  [1, "I"],
];

export function roman(n: number): string {
  let rest = Math.max(1, Math.floor(n));
  let out = "";
  for (const [value, glyph] of ROMAN) {
    while (rest >= value) {
      out += glyph;
      rest -= value;
    }
  }
  return out;
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** "2025-10" -> "Oct 2025"; a range collapses when both ends agree. */
export function formatWhen(period: {
  start: string | null;
  end: string | null;
}): string {
  const fmt = (ym: string) => {
    const [y, m] = ym.split("-");
    return `${MONTHS[Number(m) - 1] ?? ""} ${y ?? ""}`.trim();
  };
  const { start, end } = period;
  if (start && end)
    return start === end ? fmt(start) : `${fmt(start)} - ${fmt(end)}`;
  if (start) return `${fmt(start)} - present`;
  if (end) return fmt(end);
  return "";
}

// Hand-picked headline numbers per showcase project. Each value must appear
// verbatim in that project's highlights (a test checks), so they never drift
// from the write-ups.
const CURATED: Record<string, KeyNumber[]> = {
  "nyc-taxi-ml": [
    { value: "45.1M", label: "clean trips" },
    { value: "4.63 min", label: "test MAE" },
  ],
  "habitat-suitability": [
    { value: "0.907", label: "test AUC" },
    { value: "593,802 km²", label: "suitable area" },
  ],
  "rinn-microcredit-risk": [
    { value: "0.89", label: "ROC-AUC" },
    { value: "0.69", label: "default recall" },
  ],
  "nainital-tourism-vulnerability-dashboard": [
    { value: "1,029", label: "survey responses" },
    { value: "71%", label: "classifier accuracy" },
  ],
  "egypt-co2-dashboard": [
    { value: "4", label: "trend phases" },
    { value: "-1.5%/yr", label: "decline, 2016-19" },
  ],
  "blitz-4-0": [
    { value: "8", label: "sports" },
    { value: "8", label: "teams" },
  ],
};

const NUMBER_RE = /\$?\d[\d,.]*(?:\s?(?:%|M|K|min|km²))?/;
const STOP = new Set([
  "a",
  "an",
  "the",
  "of",
  "at",
  "to",
  "and",
  "with",
  "for",
]);

/**
 * Two headline numbers for a project: curated when known, else the first
 * number in each highlight with the next couple of words as its label.
 */
export function keyNumbers(project: Project): KeyNumber[] {
  const curated = CURATED[project.slug];
  if (curated) {
    const text = project.highlights.join(" ");
    const valid = curated.filter((k) => text.includes(k.value));
    if (valid.length === curated.length) return curated;
  }
  const out: KeyNumber[] = [];
  for (const line of project.highlights) {
    const match = NUMBER_RE.exec(line);
    if (!match) continue;
    const after = line
      .slice(match.index + match[0].length)
      .replace(/[^\p{L}\p{N}\s-]/gu, " ")
      .split(/\s+/)
      .filter((w) => w && !STOP.has(w.toLowerCase()))
      .slice(0, 2)
      .join(" ")
      .toLowerCase();
    out.push({ value: match[0].trim(), label: after });
    if (out.length === 2) break;
  }
  return out;
}

function projectLinks(project: Project): { label: string; href: string }[] {
  const links: { label: string; href: string }[] = [];
  if (project.links.repo)
    links.push({ label: "view repository", href: project.links.repo });
  if (project.links.live)
    links.push({ label: "live", href: project.links.live });
  if (!links.length && project.cta)
    links.push({
      label: project.cta.label.toLowerCase(),
      href: project.cta.href,
    });
  return links;
}

/** Maps content to card faces, in deck order: projects, achievements, certificates. */
export function toCards(
  projects: Project[],
  achievements: Achievement[],
  certifications: Certification[],
  related: Project[] = projects,
): DeckCard[] {
  const cards: DeckCard[] = [];
  const next = () => {
    const i = cards.length;
    return { numeral: roman(i + 1), tone: TONES[i % TONES.length]! };
  };
  for (const p of projects) {
    cards.push({
      kind: "project",
      id: `project-${p.slug}`,
      ...next(),
      title: p.shortTitle ?? p.title,
      tagline: p.tagline ?? p.summary,
      numbers: keyNumbers(p),
      stack: p.stack.slice(0, 4),
      links: projectLinks(p),
      image: p.image,
    });
  }
  for (const a of achievements) {
    const project = related.find((p) => p.slug === a.projectSlug);
    cards.push({
      kind: "achievement",
      id: `achievement-${a.slug}`,
      ...next(),
      title: a.event,
      result: a.result,
      event: a.event,
      organiser: a.organiser,
      project: project ? (project.shortTitle ?? project.title) : null,
      note: a.details[0] ?? null,
      when: formatWhen(a.period),
    });
  }
  certifications.forEach((c, i) => {
    cards.push({
      kind: "certificate",
      id: `certificate-${i}-${c.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      ...next(),
      title: c.name,
      issuer: c.issuer,
      when: formatWhen(c.period),
    });
  });
  return cards;
}

export function filterCards(cards: DeckCard[], filter: DeckFilter): DeckCard[] {
  return filter === "all" ? cards : cards.filter((c) => c.kind === filter);
}

export const KIND_LABEL: Record<DeckKind, string> = {
  project: "project",
  achievement: "achievement",
  certificate: "certificate",
};

/** Accessible name for a face-down card. */
export function cardName(card: DeckCard): string {
  return `Card ${card.numeral}, ${KIND_LABEL[card.kind]}: ${card.title}`;
}

// ---------------------------------------------------------------------------
// Randomness

/** mulberry32: tiny, fast, good enough for card order. */
export function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates over a copy; same seed, same order. */
export function shuffled<T>(items: readonly T[], rng: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * The riffle the animation shows: the deck cut in two (top half may be one
 * larger), then cards dropped alternately from each half. Returns, for each
 * slot of the interleaved stack, which card index lands there.
 */
export function riffleSequence(n: number): number[] {
  const cut = Math.ceil(n / 2);
  const out: number[] = [];
  for (let k = 0; k < cut; k++) {
    out.push(k);
    if (cut + k < n) out.push(cut + k);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Layout

export interface FanOptions {
  /** Distance from the pivot (below the fan) to the card centres, px. */
  radius: number;
  /** Angle between neighbouring cards, degrees. */
  step: number;
  /** Widest the fan may open, degrees (tighter step when many cards). */
  maxSpread: number;
  /** Spin offset added to every card, degrees (wraps around the fan). */
  offset?: number;
}

export interface CardPose {
  /** Offset of the card centre from the fan's apex, px (y grows downwards). */
  x: number;
  y: number;
  rotation: number;
  /** 0..1, fades cards at the ends of a spun fan. */
  opacity: number;
}

/** Wraps an angle into [-half, half). */
function wrap(angle: number, half: number): number {
  const span = half * 2;
  return ((((angle + half) % span) + span) % span) - half;
}

/**
 * Card poses on an arc around a pivot `radius` px below the apex. With an
 * offset the cards slide along the arc, wrapping from one end to the other,
 * and fade as they near the seam.
 */
export function fanLayout(n: number, o: FanOptions): CardPose[] {
  if (n <= 0) return [];
  const step = n > 1 ? Math.min(o.step, o.maxSpread / (n - 1)) : 0;
  const half = (step * n) / 2;
  const offset = o.offset ?? 0;
  const poses: CardPose[] = [];
  for (let i = 0; i < n; i++) {
    const base = (i - (n - 1) / 2) * step;
    const angle = offset && n > 1 ? wrap(base + offset, half) : base;
    const rad = (angle * Math.PI) / 180;
    const edge = half - Math.abs(angle);
    const opacity = offset && n > 1 ? Math.max(0, Math.min(1, edge / step)) : 1;
    poses.push({
      x: round(o.radius * Math.sin(rad)),
      y: round(o.radius * (1 - Math.cos(rad))),
      rotation: round(angle),
      opacity: round(opacity),
    });
  }
  return poses;
}

const round = (v: number) => Math.round(v * 100) / 100;

export interface StageGeometry extends FanOptions {
  cardW: number;
  cardH: number;
  faceW: number;
  faceH: number;
  /** Stage height, px: just enough for a face card. */
  stageH: number;
  /** Fan apex (centre of the middle card) from the stage top, px. */
  apexY: number;
  /** Centre of the picked face from the stage top, px. */
  faceY: number;
}

/** Fan and stage sizes for a stage width: tighter and smaller on phones. */
export function stageFor(width: number): StageGeometry {
  const base =
    width < 520
      ? { radius: 400, step: 5, maxSpread: 32, cardW: 66, cardH: 110 }
      : width < 820
        ? { radius: 760, step: 5.6, maxSpread: 50, cardW: 90, cardH: 150 }
        : { radius: 1000, step: 6.2, maxSpread: 60, cardW: 108, cardH: 178 };
  const faceW = Math.min(width < 520 ? 248 : 272, Math.max(200, width - 24));
  const faceH = Math.round(faceW * 1.5);
  // Phones keep the "back" key under the face, so the stage grows a row.
  const narrow = width < 560;
  return {
    ...base,
    faceW,
    faceH,
    stageH: faceH + (narrow ? 48 : 24),
    apexY: Math.round(base.cardH / 2 + 22),
    faceY: Math.round(12 + faceH / 2),
  };
}

/**
 * Stage height while the fan rests: down to the lowest card corner plus a
 * strip of table, so a short deck leaves no dead space.
 */
export function restHeight(g: StageGeometry, n: number): number {
  const last = fanLayout(Math.max(1, n), g)[0]!;
  const rad = (Math.abs(last.rotation) * Math.PI) / 180;
  // Lowest point of the outermost (rotated) card.
  const drop =
    (g.cardH / 2) * Math.cos(rad) + (g.cardW / 2) * Math.sin(rad) + last.y;
  return Math.round(g.apexY + drop + 44);
}

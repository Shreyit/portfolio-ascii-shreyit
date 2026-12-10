import type {
  Education,
  Experience,
  Extracurricular,
  Profile,
  Project,
  ResearchEntry,
  Skill,
} from "@/content/schema";

/** Everything the printout reads. Passed in so tests can use fixtures. */
export interface ResumeFacts {
  profile: Profile;
  education: readonly Education[];
  experience: readonly Experience[];
  projects: readonly Project[];
  research: readonly ResearchEntry[];
  skills: readonly Skill[];
  extracurriculars: readonly Extracurricular[];
}

export interface ReceiptRow {
  label: string;
  value: string;
}

export const RECEIPT_NUMBER = "2027";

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

/** "2026-05" -> "May 2026". */
export function formatMonth(ym: string): string {
  const [year, month] = ym.split("-");
  const name = MONTHS[Number(month) - 1];
  return name && year ? `${name} ${year}` : ym;
}

function formatPeriod(period: {
  start: string | null;
  end: string | null;
}): string {
  if (!period.start) return "";
  if (period.end === period.start) return formatMonth(period.start);
  return `${formatMonth(period.start)} – ${period.end ? formatMonth(period.end) : "Present"}`;
}

/** "Tata Institute of Social Sciences, Mumbai" -> "TISS Mumbai". */
export function shortInstitution(name: string): string {
  const [body = name, city] = name.split(",").map((part) => part.trim());
  const initials = body
    .split(/\s+/)
    .filter((word) => /^[A-Z]/.test(word))
    .map((word) => word[0])
    .join("");
  const short = initials.length >= 2 ? initials : body;
  return city ? `${short} ${city}` : short;
}

/**
 * "Bachelor of Science (BS) in Analytics and Sustainability Studies"
 * -> "BS Analytics & Sustainability".
 */
export function shortDegree(degree: string): string {
  const abbr = /\(([^)]+)\)/.exec(degree)?.[1];
  const subject = degree.split(/\s+in\s+/)[1];
  if (!abbr || !subject) return degree;
  const field = subject.replace(/\s+and\s+/g, " & ").replace(/\s+Studies$/, "");
  return `${abbr} ${field}`;
}

/** Receipt-sized project names, keyed by slug. Unknown slugs fall back to the title. */
const SHORT_PROJECT: Record<string, string> = {
  "nyc-taxi-ml": "NYC Taxi ML",
  "rinn-microcredit-risk": "Rinn",
  "nainital-tourism-vulnerability-dashboard": "Nainital TVI",
  "blitz-4-0": "BLITZ",
  "egypt-co2-dashboard": "Egypt CO2",
};

/** Receipt order: these first when present, then other featured work. */
const PROJECT_PICKS = [
  "nyc-taxi-ml",
  "nainital-tourism-vulnerability-dashboard",
  "rinn-microcredit-risk",
];

export function pickProjects(
  projects: readonly Project[],
  count = 3,
): Project[] {
  const bySlug = new Map(projects.map((p) => [p.slug, p]));
  const first = PROJECT_PICKS.flatMap((slug) => bySlug.get(slug) ?? []);
  const rest = projects.filter(
    (p) => p.featured && !PROJECT_PICKS.includes(p.slug),
  );
  return [...first, ...rest].slice(0, count);
}

export function shortProject(project: Project): string {
  return (
    SHORT_PROJECT[project.slug] ??
    project.title.split(/[:–—]/)[0]?.trim() ??
    project.title
  );
}

/** "Bachelor’s BLITZ 4.0 – Sports Fest" -> "BLITZ"; "Sankhya – ..." -> "Sankhya". */
export function shortFest(organisation: string): string {
  const head = organisation.split(/\s+[–—-]\s+/)[0] ?? organisation;
  const words = head.split(/\s+/);
  return (
    words.find((word) => /^[A-Z]{3,}$/.test(word)) ?? words[0] ?? organisation
  );
}

const STACK_PICKS = ["Python", "SQL", "RAG", "FastAPI", "AWS"];

/** Skill name without its parenthetical ("AWS (EC2, ...)" -> "AWS"). */
const bareSkill = (name: string) => name.replace(/\s*\(.*\)\s*$/, "");

export function buildReceiptRows(facts: ResumeFacts): ReceiptRow[] {
  const rows: ReceiptRow[] = [];
  const job = facts.experience[0];
  if (job) {
    rows.push({ label: "ROLE", value: job.role });
    rows.push({ label: "AT", value: job.organisation });
  }
  rows.push({
    label: "STUDYING",
    value: `${shortDegree(facts.profile.degree)} · ${shortInstitution(facts.profile.institution)}`,
  });
  const cgpa = facts.education
    .flatMap((entry) => entry.details)
    .map((detail) => /CGPA:\s*([\d.]+)/.exec(detail)?.[1])
    .find(Boolean);
  if (cgpa) rows.push({ label: "CGPA", value: cgpa });

  const picks = pickProjects(facts.projects);
  if (picks.length > 0) {
    rows.push({
      label: "PROJECTS",
      value: picks.map(shortProject).join(" · "),
    });
  }

  if (facts.research.length > 0) {
    const places = facts.research.map(
      (entry) => entry.location.split(",")[0]?.trim() ?? entry.location,
    );
    rows.push({
      label: "FIELDWORK",
      value: `${facts.research.length} sites · ${places.join(" · ")}`,
    });
  }

  const names = new Set(facts.skills.map((skill) => bareSkill(skill.name)));
  const stack = STACK_PICKS.filter((name) => names.has(name));
  if (stack.length > 0) rows.push({ label: "STACK", value: stack.join(" · ") });

  const fests = facts.extracurriculars
    .filter((entry) => /fest/i.test(entry.organisation))
    .map((entry) => shortFest(entry.organisation));
  if (fests.length > 0) rows.push({ label: "FESTS", value: fests.join(" · ") });
  return rows;
}

/* Barcode ---------------------------------------------------------------- */

const BARS = ["█", "▌", "▐", "▍", "▎", "▏", "│", " "];

/** FNV-1a: stable 32-bit hash of a string. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A deterministic block-glyph barcode for `text`, `width` glyphs wide. */
export function barcode(text: string, width = 30): string {
  let state = hash(text) || 1;
  const body: string[] = [];
  for (let i = 0; i < width - 4; i++) {
    // xorshift32
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    body.push(BARS[state % BARS.length] ?? "│");
  }
  return `█▌${body.join("")}▐█`;
}

/** Human-readable digits printed under the bars. */
export function barcodeDigits(text: string): string {
  const digits = String(hash(text)).padStart(10, "0").slice(0, 10);
  return `${digits.slice(0, 1)} ${digits.slice(1, 6)} ${digits.slice(6)}`;
}

/* The miniature page ------------------------------------------------------ */

export const PAGE_COLS = 60;

/** Greedy word wrap; continuation lines are indented by `indent`. */
export function wrap(text: string, width: number, indent = ""): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    const limit = lines.length === 0 ? width : width - indent.length;
    if (next.length > limit && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines.map((l, i) => (i === 0 ? l : indent + l));
}

const center = (text: string, width: number) =>
  " ".repeat(Math.max(0, Math.floor((width - text.length) / 2))) + text;

/** "Title ......... date" on one line, the title truncated if it must be. */
function titled(title: string, date: string, width: number): string {
  const room = width - date.length - 1;
  const left = title.length > room ? `${title.slice(0, room - 1)}…` : title;
  if (!date) return left;
  return (
    left + " ".repeat(Math.max(1, width - left.length - date.length)) + date
  );
}

function heading(name: string, width: number): string {
  return `${name} ${"─".repeat(width - name.length - 1)}`;
}

function bullets(items: readonly string[], width: number): string[] {
  return items.flatMap((item) => wrap(`· ${item}`, width, "  "));
}

/** The whole résumé as fixed-width lines for the printed miniature. */
export function buildResumePage(
  facts: ResumeFacts,
  width = PAGE_COLS,
): string[] {
  const { profile } = facts;
  const lines: string[] = [];
  lines.push(center(profile.name.toUpperCase().split("").join(" "), width));
  const contacts = [
    profile.links.email,
    profile.links.github?.replace(/^https:\/\//, ""),
    profile.links.linkedin?.replace(/^https:\/\/(www\.)?/, ""),
  ].filter((part): part is string => Boolean(part));
  for (const line of wrap(contacts.join(" · "), width)) {
    lines.push(center(line, width));
  }
  lines.push("═".repeat(width));

  lines.push(heading("EDUCATION", width));
  for (const entry of facts.education) {
    lines.push(titled(entry.institution, formatPeriod(entry.period), width));
    lines.push(...wrap(entry.degree, width, "  "));
    lines.push(...bullets(entry.details, width));
  }
  lines.push("");

  lines.push(heading("EXPERIENCE", width));
  for (const job of facts.experience) {
    lines.push(
      titled(
        `${job.role} · ${job.organisation}`,
        formatPeriod(job.period),
        width,
      ),
    );
    lines.push(...bullets(job.highlights.slice(0, 3), width));
  }
  for (const entry of facts.research) {
    lines.push(titled(entry.title, formatPeriod(entry.period), width));
  }
  lines.push("");

  lines.push(heading("PROJECTS", width));
  const shown = facts.projects.filter((p) => p.featured).slice(0, 5);
  for (const project of shown) {
    lines.push(titled(project.title, formatPeriod(project.period), width));
    lines.push(...bullets(project.highlights.slice(0, 1), width));
  }
  lines.push("");

  lines.push(heading("LEADERSHIP", width));
  for (const entry of facts.extracurriculars) {
    lines.push(
      titled(
        `${entry.role} · ${entry.organisation.split(/,|\s[–—-]\s/)[0]}`,
        formatPeriod(entry.period),
        width,
      ),
    );
  }
  lines.push("");

  lines.push(heading("SKILLS", width));
  lines.push(
    ...wrap(
      facts.skills
        .slice(0, 16)
        .map((skill) => bareSkill(skill.name))
        .join(" · "),
      width,
    ),
  );
  return lines;
}

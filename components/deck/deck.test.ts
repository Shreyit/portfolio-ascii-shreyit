import { describe, expect, it } from "vitest";
import {
  achievements,
  certifications,
  projects,
  showcaseProjects,
} from "@/content";
import type { Project } from "@/content/schema";
import {
  cardName,
  fanLayout,
  filterCards,
  keyNumbers,
  restHeight,
  riffleSequence,
  roman,
  seededRng,
  shuffled,
  stageFor,
  toCards,
} from "./deck";

const showcase = showcaseProjects();
const cards = toCards(showcase, achievements, certifications, projects);

describe("fanLayout", () => {
  const opts = { radius: 1000, step: 6, maxSpread: 60 };

  it("is symmetric around the middle card", () => {
    const poses = fanLayout(9, opts);
    expect(poses).toHaveLength(9);
    expect(poses[4]).toEqual({ x: 0, y: 0, rotation: 0, opacity: 1 });
    for (let i = 0; i < 4; i++) {
      const a = poses[i]!;
      const b = poses[8 - i]!;
      expect(a.x).toBeCloseTo(-b.x);
      expect(a.y).toBeCloseTo(b.y);
      expect(a.rotation).toBeCloseTo(-b.rotation);
    }
  });

  it("puts cards on an arc that drops towards the ends", () => {
    const poses = fanLayout(5, opts);
    expect(poses[0]!.rotation).toBe(-12);
    expect(poses[1]!.y).toBeGreaterThan(0);
    expect(poses[0]!.y).toBeGreaterThan(poses[1]!.y);
    // x = r sin(angle)
    expect(poses[0]!.x).toBeCloseTo(-1000 * Math.sin((12 * Math.PI) / 180), 1);
  });

  it("tightens the step so a big deck never opens past maxSpread", () => {
    const poses = fanLayout(31, opts);
    expect(poses[0]!.rotation).toBeCloseTo(-30);
    expect(poses[30]!.rotation).toBeCloseTo(30);
  });

  it("handles empty and single-card decks", () => {
    expect(fanLayout(0, opts)).toEqual([]);
    expect(fanLayout(1, { ...opts, offset: 40 })).toEqual([
      { x: 0, y: 0, rotation: 0, opacity: 1 },
    ]);
  });

  it("wraps spun cards around the fan and fades them at the seam", () => {
    const still = fanLayout(6, opts);
    const spun = fanLayout(6, { ...opts, offset: 6 });
    // Every card moved one slot right; the last wrapped to the far left.
    expect(spun[0]!.rotation).toBeCloseTo(still[1]!.rotation);
    expect(spun[5]!.rotation).toBeCloseTo(still[0]!.rotation);
    const half = fanLayout(6, { ...opts, offset: 3 });
    expect(Math.min(...half.map((p) => p.opacity))).toBeLessThan(1);
    expect(spun.every((p) => p.opacity >= 0 && p.opacity <= 1)).toBe(true);
  });
});

describe("stage geometry", () => {
  it("shrinks cards on phones and keeps the face inside the stage", () => {
    for (const width of [328, 600, 1152]) {
      const g = stageFor(width);
      expect(g.faceW).toBeLessThanOrEqual(width);
      expect(g.faceY + g.faceH / 2).toBeLessThanOrEqual(g.stageH);
    }
    expect(stageFor(328).cardW).toBeLessThan(stageFor(1152).cardW);
  });

  it("keeps the resting fan inside the stage width on a 360 px phone", () => {
    const g = stageFor(328);
    const poses = fanLayout(9, g);
    const reach = Math.max(...poses.map((p) => Math.abs(p.x))) + g.cardW / 2;
    expect(reach * 2).toBeLessThanOrEqual(328 + 16);
  });

  it("is shorter at rest than with a card open", () => {
    const g = stageFor(1152);
    expect(restHeight(g, 9)).toBeLessThan(g.stageH);
    expect(restHeight(g, 2)).toBeLessThan(restHeight(g, 9));
  });
});

describe("shuffle", () => {
  it("is deterministic for a seed and keeps every card", () => {
    const ids = cards.map((c) => c.id);
    const a = shuffled(ids, seededRng(42));
    const b = shuffled(ids, seededRng(42));
    expect(a).toEqual(b);
    expect([...a].sort()).toEqual([...ids].sort());
    expect(shuffled(ids, seededRng(43))).not.toEqual(a);
  });

  it("does not touch the input", () => {
    const ids = ["a", "b", "c"];
    shuffled(ids, seededRng(1));
    expect(ids).toEqual(["a", "b", "c"]);
  });

  it("riffles two halves alternately", () => {
    expect(riffleSequence(6)).toEqual([0, 3, 1, 4, 2, 5]);
    expect(riffleSequence(5)).toEqual([0, 3, 1, 4, 2]);
    expect(riffleSequence(1)).toEqual([0]);
  });

  it("seeded rng stays in [0, 1)", () => {
    const rng = seededRng(7);
    for (let i = 0; i < 1000; i++) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe("item -> face", () => {
  it("deals projects, then achievements, then certificates", () => {
    expect(cards).toHaveLength(
      showcase.length + achievements.length + certifications.length,
    );
    expect(cards.map((c) => c.numeral).slice(0, 3)).toEqual(["I", "II", "III"]);
    expect(new Set(cards.map((c) => c.id)).size).toBe(cards.length);
    expect(filterCards(cards, "project")).toHaveLength(showcase.length);
    expect(filterCards(cards, "achievement")).toHaveLength(achievements.length);
    expect(filterCards(cards, "certificate")).toHaveLength(
      certifications.length,
    );
    expect(filterCards(cards, "all")).toBe(cards);
  });

  it("gives every project two headline numbers taken from its highlights", () => {
    for (const project of showcase) {
      const numbers = keyNumbers(project);
      expect(numbers, project.slug).toHaveLength(2);
      for (const n of numbers) {
        expect(project.highlights.join(" "), project.slug).toContain(n.value);
      }
    }
  });

  it("falls back to numbers parsed from the highlights", () => {
    const project = {
      ...showcase[0]!,
      slug: "unknown",
      highlights: [
        "Scored 12,400 survey rows in total.",
        "No numbers here.",
        "Cut costs by 30% for the lab.",
      ],
    } as Project;
    expect(keyNumbers(project)).toEqual([
      { value: "12,400", label: "survey rows" },
      { value: "30%", label: "lab" },
    ]);
  });

  it("maps project fields onto the face", () => {
    const nyc = cards.find((c) => c.id === "project-nyc-taxi-ml");
    expect(nyc?.kind).toBe("project");
    if (nyc?.kind !== "project") return;
    expect(nyc.title).toBe("NYC Taxi ML");
    expect(nyc.tagline).toBe("Predict trip duration and fare");
    expect(nyc.stack.length).toBeLessThanOrEqual(4);
    expect(nyc.image?.src).toMatch(/^\//);
  });

  it("names the achievement's project and the certificate's issuer", () => {
    const [achievement] = filterCards(cards, "achievement");
    expect(achievement?.kind).toBe("achievement");
    if (achievement?.kind === "achievement") {
      expect(achievement.result).toBe("Runner-up");
      expect(achievement.project).toMatch(/Safewater/);
      expect(achievement.when).toBe("Oct 2026");
    }
    const [cert] = filterCards(cards, "certificate");
    if (cert?.kind === "certificate") {
      expect(cert.issuer).toBe("MathWorks Training Services");
      expect(cardName(cert)).toBe("Card VIII, certificate: MATLAB Onramp");
    }
  });

  it("writes roman numerals", () => {
    expect([1, 4, 9, 12, 14, 40, 90].map(roman)).toEqual([
      "I",
      "IV",
      "IX",
      "XII",
      "XIV",
      "XL",
      "XC",
    ]);
  });
});

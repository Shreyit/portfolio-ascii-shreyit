/**
 * Data for the decoration round the desk: the books on the wall shelves
 * and the fairy lights strung above them. Pure, so it can be tested and
 * rendered on the server with no client code.
 */

export type BookTone =
  | "base"
  | "surface"
  | "overlay"
  | "iris"
  | "rose"
  | "gold"
  | "love"
  | "foam"
  | "pine"
  | "cream";

export interface Book {
  title: string;
  /** Spine height, as a percentage of the shelf bay. */
  h: number;
  /** Spine thickness, in rem. */
  w: number;
  tone: BookTone;
  /** Leans on its neighbour: degrees, negative leans left. */
  lean?: number;
}

/** A shelf: books, a bookend or a small object, left to right. */
export type ShelfItem =
  | { kind: "book"; book: Book }
  | { kind: "bookend" }
  | { kind: "plant" }
  | { kind: "frame" }
  | { kind: "cat" }
  | { kind: "clock" }
  | { kind: "stack"; titles: string[] };

const b = (
  title: string,
  h: number,
  w: number,
  tone: BookTone,
  lean?: number,
): ShelfItem => ({ kind: "book", book: { title, h, w, tone, lean } });

/**
 * Three shelves each side of the monitor. The left side's books gather
 * towards the monitor (its first shelf is the one phones keep); the right
 * side's start from it.
 */
export const SHELVES: Record<"left" | "right", ShelfItem[][]> = {
  left: [
    [
      { kind: "plant" },
      b("Linear Algebra", 82, 1.15, "overlay"),
      b("Statistics", 90, 1.35, "gold"),
      b("ML", 74, 1.05, "iris"),
      b("Deep Learning", 94, 1.4, "surface"),
      b("Python", 80, 1.2, "foam"),
      { kind: "bookend" },
    ],
    [
      { kind: "frame" },
      b("Pandas", 72, 1, "rose", -9),
      b("SQL", 78, 1.15, "pine"),
      b("Data Viz", 88, 1.25, "love"),
      b("Causal Inference", 96, 1.3, "base"),
      b("FastAPI", 76, 1.05, "cream"),
    ],
    [
      { kind: "cat" },
      { kind: "stack", titles: ["NOTEBOOK", "FIELD NOTES", "TISS '25"] },
      b("TypeScript", 84, 1.15, "iris"),
      b("Algorithms", 92, 1.4, "overlay"),
      { kind: "bookend" },
    ],
  ],
  right: [
    [
      { kind: "bookend" },
      b("Sustainability", 96, 1.45, "pine"),
      b("GIS", 72, 1.1, "foam"),
      b("Remote Sensing", 90, 1.25, "base"),
      b("Ecology", 80, 1.15, "gold"),
      b("Climate", 74, 1, "love", 8),
    ],
    [
      b("Research Methods", 96, 1.45, "rose"),
      b("Econometrics", 88, 1.3, "surface"),
      b("Surveys", 72, 1, "cream"),
      b("Design", 80, 1.2, "iris"),
      { kind: "plant" },
    ],
    [
      { kind: "clock" },
      b("R", 70, 0.95, "foam"),
      b("Fieldwork", 86, 1.2, "overlay"),
      { kind: "frame" },
    ],
  ],
};

export interface Bulb {
  /** Position on the wall, in percent of the lights' box. */
  x: number;
  y: number;
  tone: "warm" | "gold" | "rose";
  /** Twinkle delay and period, in seconds. */
  delay: number;
  period: number;
}

/** Pins along the wall (x, %) and how far each swag between them sags (%). */
const PINS = [0.5, 13, 26.5, 50, 73.5, 87, 99.5];
const SAGS = [62, 48, 70, 70, 48, 62];
const PIN_Y = 6;
const PER_SWAG = [6, 5, 7, 7, 5, 6];
const TONES: Bulb["tone"][] = ["warm", "gold", "warm", "rose", "gold", "warm"];

/** A hanging string sags in (near enough) a parabola between its pins. */
function sagAt(u: number, sag: number): number {
  return PIN_Y + sag * 4 * u * (1 - u);
}

/** The wire, in a 100 x 100 box stretched over the lights' area. */
export function wirePath(): string {
  let d = `M${PINS[0]} ${PIN_Y}`;
  for (let i = 0; i < SAGS.length; i++) {
    const x0 = PINS[i]!;
    const x1 = PINS[i + 1]!;
    // A quadratic Bezier whose control point sits at twice the sag hits
    // the parabola's lowest point exactly.
    d += ` Q${(x0 + x1) / 2} ${PIN_Y + 2 * SAGS[i]!} ${x1} ${PIN_Y}`;
  }
  return d;
}

/** Bulbs spaced along each swag, never on a pin. */
export function bulbs(): Bulb[] {
  const out: Bulb[] = [];
  let n = 0;
  for (let i = 0; i < SAGS.length; i++) {
    const x0 = PINS[i]!;
    const x1 = PINS[i + 1]!;
    const count = PER_SWAG[i]!;
    for (let k = 0; k < count; k++) {
      const u = (k + 0.5) / count;
      out.push({
        x: +(x0 + (x1 - x0) * u).toFixed(2),
        y: +sagAt(u, SAGS[i]!).toFixed(2),
        tone: TONES[n % TONES.length]!,
        // Deterministic but uneven, so neighbours never pulse together.
        delay: +(-((n * 0.73) % 3.1)).toFixed(2),
        period: +(2.6 + ((n * 0.41) % 1.8)).toFixed(2),
      });
      n++;
    }
  }
  return out;
}

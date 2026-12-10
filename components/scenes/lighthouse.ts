// Lighthouse: a colour night seascape drawn in letters. A purple-to-indigo
// sky (cell backgrounds) with sparse stars and a crescent moon in dense
// symbols; a red-and-cream tower built from a brightness-ordered alphabet;
// a rotating beam drawn as strokes along its rays; a perspective sea of
// sine + noise wave lines with a moon path, sparks and a few drifting
// vessels that light up when the beam crosses them. A small HUD reads the
// live state. Everything is per cell: no pixels, no sub-cell blocks.
import type { AsciiGrid } from "@/components/ascii/engine/grid";
import type { AsciiScene, PointerInput } from "@/components/ascii/engine/scene";
import {
  SceneColors,
  clamp,
  fbm,
  hash2,
  noise2,
  pick,
  rng,
  smoothstep,
} from "./kit";
import type { SceneDef, SceneParams } from "./types";

// --- Palette (≤ 80 colours).
const palette = new SceneColors();
const SKY = palette.ramp(
  ["#0a0420", "#180a3a", "#24125a", "#2c2478", "#463c9c", "#7466c8"],
  14,
);
const SEA = palette.ramp(
  ["#05051a", "#0b0d32", "#141a52", "#22307c", "#3c4aa8"],
  8,
);
const MOON = palette.ramp(["#4c3f86", "#9c90d8", "#e6e0ff", "#fffbee"], 8);
const BEAM = palette.ramp(
  ["#5b4a7c", "#b8946c", "#f2d9a6", "#fff4dc", "#ffffff"],
  9,
);
const RED = palette.ramp(
  ["#1c0716", "#561226", "#a32631", "#e4493d", "#ff9d7c"],
  8,
);
const WHITE = palette.ramp(
  ["#1c1832", "#575070", "#aea4b8", "#eee4d2", "#fffaf0"],
  8,
);
const WAVE = palette.ramp(["#1d2260", "#3d48a0", "#7c84d8", "#b9bcf4"], 7);
const ROCK = palette.ramp(["#140c2a", "#2a1e4c", "#463868", "#6a5a92"], 4);
const IRON = palette.ramp(["#120c22", "#2c2442", "#4e4466", "#7c7096"], 4);
const LAMP = palette.ramp(["#ffb347", "#ffd57a", "#fff0c0", "#ffffff"], 4);
const PORT = palette.add("#ff5a5a");
const STARBOARD = palette.add("#4cf0a0");
const HUD_DIM = palette.add("#8a80c4");
const HUD_HI = palette.add("#f2e6c8");

// --- Glyphs.
const C = (s: string) => s.charCodeAt(0);
const SPACE = 32;
/** Tower letters, sparse to dense. */
const LETTERS = "ivxzcunoaqpdbkhwVAKXNMH";
const MOON_RAMP = ".:oC0%#@";
const STROKE_H = C("-");
const STROKE_V = C("|");
const STROKE_D = C("\\");
const STROKE_A = C("/");

const STEP = 1 / 60; // fixed timestep (s)
const MAX_DT = 0.1;
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const K_TILT = 0.2; // screen tilt of the beam per unit of depth direction
const MAX_RIPPLES = 6;
const APEX = 6; // beam apex behind the lamp (square units)
const SPARK_RATE = 0.05;

/** Wrap an angle difference to -π..π. */
const wrap = (a: number) => {
  a %= TAU;
  if (a > Math.PI) a -= TAU;
  if (a < -Math.PI) a += TAU;
  return a;
};

const BOAT_SMALL = [" |\\ ", "\\__/"];
const BOAT_BIG = ["  |\\  ", "  |_\\ ", "\\____/"];

interface Vessel {
  X: number;
  Z: number;
  vx: number;
  lit: number;
  lamp: number;
}

class LighthouseScene implements AsciiScene {
  private W = 0;
  private H = 0;
  private hy = 0; // horizon row
  private seaRows = 0;
  private s = 1; // rows / 36
  // Static per-cell layers.
  private skyBase = new Float32Array(0);
  private moonCode = new Uint16Array(0);
  private moonCol = new Uint8Array(0);
  private stars = new Int32Array(0);
  private rowZ = new Float32Array(0);
  private rowD = new Float32Array(0);
  private rowK1 = new Float32Array(0);
  private rowK2 = new Float32Array(0);
  private rowPh = new Float32Array(0);
  // Frame buffers.
  private code = new Uint16Array(0);
  private fg = new Uint8Array(0);
  private bg = new Uint8Array(0);
  private tower = new Uint8Array(0); // 1 where the tower covers the cell
  // Geometry.
  private lx = 0; // tower axis column
  private lampY = 0; // lamp row
  private topY = 0; // first body row
  private baseY = 0; // last body row
  private hwTop = 0;
  private hwBase = 0;
  private mx = 0;
  private my = 0;
  private mr = 0;
  private f = 1; // columns per world unit at depth 1
  private Xl = 0;
  private Zl = 0;
  // State.
  t = 0;
  theta = 0; // beam bearing (rad): 0 away, π/2 right, π towards us
  private acc = 0;
  private rand = rng(23);
  private vessels: Vessel[] = [];
  private ripples = new Float32Array(MAX_RIPPLES * 3); // X, Z, age
  private wasDown = false;
  private target = Number.NaN;
  /** Last frame's counters, shown in the HUD and read by tests. */
  letters = 0;
  sparks = 0;
  litVessels = 0;

  constructor(private readonly params: SceneParams) {}

  init(grid: AsciiGrid): void {
    this.build(grid.cols, grid.rows);
  }

  private build(W: number, H: number): void {
    this.W = W;
    this.H = H;
    const s = H / 36;
    this.s = s;
    const n = W * H;
    const hy = Math.round(H * 0.66);
    this.hy = hy;
    this.seaRows = H - hy;
    this.skyBase = new Float32Array(n);
    this.moonCode = new Uint16Array(n);
    this.moonCol = new Uint8Array(n);
    this.code = new Uint16Array(n);
    this.fg = new Uint8Array(n);
    this.bg = new Uint8Array(n);
    this.tower = new Uint8Array(n);
    this.t = 0;
    this.theta = 250 * DEG;
    this.acc = 0;
    this.rand = rng(23);
    this.ripples.fill(0);
    for (let k = 0; k < MAX_RIPPLES; k += 1) this.ripples[k * 3 + 2] = 99;
    this.wasDown = false;
    this.target = Number.NaN;

    // Tower and moon placement.
    this.lx = Math.round(W * (W < 100 ? 0.62 : 0.68)) + 0.5;
    this.topY = Math.round(10 * s);
    this.baseY = hy + Math.round(1 * s);
    this.lampY = this.topY - 2.5 * s;
    this.hwTop = 3.4 * Math.max(0.8, s);
    this.hwBase = 5.2 * Math.max(0.8, s);
    this.mr = Math.min(12 * s, W * 0.12);
    this.mx = Math.round(W * (W < 100 ? 0.22 : 0.2));
    this.my = Math.round(9.5 * s);

    // Sky: purple at the top to indigo, a blue-violet glow at the horizon,
    // a soft halo round the moon.
    const { mx, my, mr } = this;
    for (let y = 0; y < hy; y += 1) {
      const g = y / hy;
      const glow = 0.28 * Math.exp(-(hy - 1 - y) / (2.2 * s));
      for (let x = 0; x < W; x += 1) {
        const i = y * W + x;
        const dx = x + 0.5 - mx;
        const dy = (y + 0.5 - my) * 2;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const halo =
          dist < mr ? 0.26 : 0.26 * Math.exp(-(dist - mr) / (mr * 0.75));
        this.skyBase[i] = 0.06 + 0.22 * g * g + glow + halo;
        this.moonCode[i] = SPACE;
        // Crescent: the disc minus a shifted shadow disc.
        if (dist < mr + 0.6) {
          const sx = dx - 0.62 * mr;
          const sy = dy + 0.28 * mr;
          const ds = Math.sqrt(sx * sx + sy * sy) - mr * 0.9;
          const limb = mr - dist;
          const tex = fbm(x * 0.18, y * 0.36, 3, 5);
          if (ds > 0) {
            const depth = Math.min(limb, ds);
            const lum =
              clamp(0.25 + 0.75 * smoothstep(-0.6, mr * 0.32, depth)) *
              (1.08 - 0.45 * tex);
            this.moonCode[i] = C(
              MOON_RAMP[
                Math.min(
                  MOON_RAMP.length - 1,
                  Math.floor(clamp(lum) * MOON_RAMP.length),
                )
              ]!,
            );
            this.moonCol[i] = pick(MOON, lum);
          } else if (limb > 1 && hash2(x, y, 3) < 0.1 + 0.25 * tex) {
            // Earthshine on the dark side.
            this.moonCode[i] = C(tex > 0.5 ? "o" : ".");
            this.moonCol[i] = MOON[0]!;
          }
        }
      }
    }

    // Stars: sparse, away from the moon and the tower.
    const pr = rng(91);
    const starList: number[] = [];
    const want = Math.round(W * hy * 0.012);
    for (let k = 0; k < want * 3 && starList.length < want; k += 1) {
      const x = Math.floor(pr() * W);
      const y = Math.floor(pr() * (hy - 3));
      const dx = x + 0.5 - mx;
      const dy = (y + 0.5 - my) * 2;
      if (Math.sqrt(dx * dx + dy * dy) < mr * 1.7) continue;
      if (Math.abs(x + 0.5 - this.lx) < this.hwBase + 3) continue;
      starList.push(y * W + x);
    }
    this.stars = Int32Array.from(starList);

    // Sea rows: depth per row (camera at the shore) and wave numbers.
    const sr = this.seaRows;
    this.rowZ = new Float32Array(sr);
    this.rowD = new Float32Array(sr);
    this.rowK1 = new Float32Array(sr);
    this.rowK2 = new Float32Array(sr);
    this.rowPh = new Float32Array(sr);
    const ph = rng(5);
    for (let r = 0; r < sr; r += 1) {
      const d = (r + 0.5) / sr;
      this.rowZ[r] = sr / (r + 0.6);
      this.rowD[r] = d;
      this.rowK1[r] = 0.5 / (0.35 + 2.2 * d);
      this.rowK2[r] = 1.25 / (0.35 + 2.2 * d);
      this.rowPh[r] = r * 2.3 + ph() * 2;
    }
    this.f = sr * 2;
    const rl = this.baseY - hy + 0.5;
    this.Zl = sr / (rl + 0.6);
    this.Xl = ((this.lx - W / 2) * this.Zl) / this.f;

    // Vessels: 2 on narrow screens, 3 on wide ones.
    const vr = rng(77);
    const count = W < 100 ? 2 : 3;
    this.vessels = [];
    for (let k = 0; k < count; k += 1) {
      const Z = 1.5 + vr() * 5 + k * 1.2;
      const span = ((W / 2) * Z) / this.f;
      this.vessels.push({
        X: (-0.85 + (1.4 * (k + vr() * 0.5)) / count) * span,
        Z,
        vx: (vr() < 0.5 ? -1 : 1) * (0.05 + vr() * 0.06),
        lit: 0,
        lamp: k % 2 === 0 ? PORT : STARBOARD,
      });
    }
  }

  private beamWidth(): number {
    return clamp(this.params.beamWidth ?? 11, 1, 30) * DEG;
  }

  /** One fixed step: beam rotation, vessels, ripples. */
  private step(): void {
    this.t += STEP;
    const speed = clamp(this.params.beamSpeed ?? 1, 0, 4) * (TAU / 5);
    let dtheta = speed;
    if (!Number.isNaN(this.target)) {
      dtheta +=
        0.75 * Math.max(speed, 0.6) * Math.sin(this.target - this.theta);
    }
    this.theta = (this.theta + dtheta * STEP + TAU) % TAU;

    const w = this.beamWidth();
    for (const v of this.vessels) {
      v.X += v.vx * STEP;
      const span = ((this.W / 2) * v.Z) / this.f + 1;
      if (v.X > span) v.X = -span;
      if (v.X < -span) v.X = span;
      const brg = Math.atan2(v.X - this.Xl, v.Z - this.Zl);
      const hit = Math.abs(wrap(brg - this.theta)) < w * 1.4;
      v.lit = hit ? 1 : Math.max(0, v.lit - STEP * 1.6);
    }
    for (let k = 0; k < MAX_RIPPLES; k += 1) {
      this.ripples[k * 3 + 2] = this.ripples[k * 3 + 2]! + STEP;
    }
  }

  /** A splash at grid cell (x, y) on the sea: one expanding ring. */
  splash(x: number, y: number): void {
    const r = y - this.hy;
    if (r < 0 || r >= this.seaRows) return;
    const Z = this.seaRows / (r + 0.6);
    const X = ((x - this.W / 2) * Z) / this.f;
    // Reuse the oldest slot.
    let slot = 0;
    for (let k = 1; k < MAX_RIPPLES; k += 1) {
      if (this.ripples[k * 3 + 2]! > this.ripples[slot * 3 + 2]!) slot = k;
    }
    this.ripples[slot * 3] = X;
    this.ripples[slot * 3 + 1] = Z;
    this.ripples[slot * 3 + 2] = 0;
  }

  update(grid: AsciiGrid, _t: number, dtMs: number, pointer: PointerInput) {
    if (grid.cols !== this.W || grid.rows !== this.H) this.init(grid);
    // Hover steers the beam a little toward the pointer.
    if (pointer.active) {
      const py = pointer.y;
      if (py >= this.hy) {
        const r = py - this.hy;
        const Z = this.seaRows / (r + 0.6);
        const X = ((pointer.x - this.W / 2) * Z) / this.f;
        this.target = Math.atan2(X - this.Xl, Z - this.Zl);
      } else {
        const vx = pointer.x - this.lx;
        const vy = (py - this.lampY) * 2;
        this.target = Math.atan2(vx, vy / K_TILT);
      }
    } else {
      this.target = Number.NaN;
    }
    if (pointer.down && pointer.active && !this.wasDown) {
      this.splash(pointer.x, pointer.y);
    }
    this.wasDown = !!pointer.down;
    this.acc += Math.min(MAX_DT, Math.max(0, dtMs / 1000));
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.step();
    }
    this.draw(grid);
  }

  staticFrame(grid: AsciiGrid): void {
    this.build(grid.cols, grid.rows);
    const hold = 232 * DEG;
    for (let k = 0; k < 150; k += 1) {
      this.theta = hold;
      this.step();
    }
    this.theta = hold;
    this.splash(this.W * 0.32, this.hy + this.seaRows * 0.7);
    for (let k = 0; k < 40; k += 1) {
      this.step();
      this.theta = hold;
    }
    this.draw(grid);
  }

  private draw(grid: AsciiGrid): void {
    const { W, H, hy, s, code, fg, bg, tower } = this;
    const t = this.t;
    const b = this.theta;
    const sb = Math.sin(b);
    const cb = Math.cos(b);
    const w = this.beamWidth();
    const swell = clamp(this.params.swell ?? 1, 0, 3);
    const glitter = clamp(this.params.glitter ?? 0.6, 0, 1);
    const rand = this.rand;

    // Beam in screen space: an axis through the lamp, tilted down toward
    // the horizon when it points away, up when it points at us.
    const ax0 = sb;
    const ay0 = K_TILT * cb;
    const alen = Math.sqrt(ax0 * ax0 + ay0 * ay0);
    const ax = ax0 / alen;
    const ay = ay0 / alen;
    const wS = Math.min(1.2, w / Math.max(0.34, alen));
    const cosW = Math.cos(wS);
    const reach = W * (0.35 + 0.9 * alen);
    const face = smoothstep(-0.55, -0.97, cb); // pointing at the viewer
    // Pointing away we see the beam's back: it dims as it goes behind.
    const away = 1 - 0.8 * smoothstep(0.2, 0.9, cb);
    const lampX = this.lx + this.swayAt(this.lampY);
    const lampY = this.lampY;

    // 1. Sky, stars, moon, beam.
    for (let y = 0; y < hy; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const i = y * W + x;
        let v = this.skyBase[i]!;
        let ch = this.moonCode[i]!;
        let col = this.moonCol[i]!;
        const vx = x + 0.5 - lampX;
        const vy = (y + 0.5 - lampY) * 2;
        const r = Math.sqrt(vx * vx + vy * vy) + 1e-3;
        // Angles are measured from an apex just behind the lamp, so the
        // fan leaves the lantern already as wide as its glass.
        const px = vx + ax * APEX;
        const py = vy + ay * APEX;
        const pr = Math.sqrt(px * px + py * py) + 1e-3;
        const cosA = (px * ax + py * ay) / pr;
        let I = 0;
        let haze = 0;
        if (cosA > cosW && r < reach) {
          const diff = Math.acos(Math.min(1, cosA));
          const side = px * ay - py * ax;
          const sdiff = side < 0 ? -diff : diff;
          // A fan of discrete rays, flickering slightly along their length.
          const q = 0.5 + 0.5 * Math.cos((sdiff / wS) * Math.PI * 4.5);
          const rays =
            0.3 +
            0.7 *
              q *
              q *
              (0.75 + 0.25 * noise2(r * 0.15 - t * 2, sdiff * 20, 17));
          const core = diff < wS * 0.12 ? 1.5 : 1;
          // Linear angular falloff along the fan; fades with distance.
          haze =
            (1 - diff / wS) *
            Math.exp(-r / (W * 0.6)) *
            (1 - smoothstep(reach * 0.5, reach, r)) *
            smoothstep(0.5, 3.5, r) *
            (1 - 0.95 * face) *
            away;
          I = haze * core * rays;
        }
        // Flare when the lamp faces us: bloom + a horizontal streak.
        let flare = 0;
        if (face > 0) {
          flare =
            face *
            (Math.exp(-r / (1.2 + 2.6 * face)) * 1.3 +
              0.8 *
                Math.exp(-Math.abs(vy) / 0.7) *
                Math.exp(-Math.abs(vx) / (W * 0.22)));
        }
        v += haze * 0.75 + flare * 0.5;
        const light = I + flare;
        if (ch !== SPACE) {
          // The moon stays legible under the beam; it only brightens.
          if (light > 0.3) col = pick(MOON, 0.75 + light * 0.25);
        } else if (light > 0.45 || light > 0.05 + 0.3 * hash2(x, y, 7)) {
          ch =
            flare > I
              ? Math.abs(vy) < 1.5 && flare < 0.9
                ? C(flare > 0.35 ? "=" : "-")
                : flare > 0.9
                  ? C("@")
                  : flare > 0.6
                    ? C("O")
                    : flare > 0.35
                      ? C("o")
                      : C(".")
              : this.stroke(vx, vy);
          col = pick(BEAM, clamp(light * 0.85 + 0.1));
        }
        code[i] = ch;
        fg[i] = col;
        bg[i] = pick(SKY, v);
      }
    }
    // Stars twinkle (drawn under the beam strokes: only on empty sky).
    const tw = Math.floor(t * 2.5);
    for (let k = 0; k < this.stars.length; k += 1) {
      const i = this.stars[k]!;
      if (code[i] !== SPACE) continue;
      const h = hash2(k, tw, 13);
      const big = hash2(k, 0, 29);
      code[i] = big > 0.9 ? C("*") : big > 0.65 ? C("+") : C(".");
      fg[i] = h > 0.15 ? MOON[3 + Math.floor(big * 4)]! : MOON[1]!;
    }

    // 2. Sea: wave lines, moon path, beam footprint, ripples, sparks.
    let sparks = 0;
    const sr = this.seaRows;
    for (let r = 0; r < sr; r += 1) {
      const y = hy + r;
      const d = this.rowD[r]!;
      const Z = this.rowZ[r]!;
      const k1 = this.rowK1[r]!;
      const k2 = this.rowK2[r]!;
      const ph = this.rowPh[r]!;
      const amp = swell * (0.4 + 0.6 * d);
      const pathW = 1.5 + 9 * d;
      const glowRow = 0.3 * Math.exp(-r / (1.1 * s));
      for (let x = 0; x < W; x += 1) {
        const i = y * W + x;
        const X = ((x + 0.5 - W / 2) * Z) / this.f;
        // Heightfield: two travelling sines + drifting noise.
        let hv =
          amp *
          (0.55 * Math.sin(x * k1 + ph - t * 1.1) +
            0.3 * Math.sin(x * k2 + ph * 1.7 + t * 1.6) +
            0.6 * (noise2(x * k1 * 0.35, r * 0.8 + t * 0.3, 41) - 0.5));
        // Ripples: expanding rings in world space.
        for (let k = 0; k < MAX_RIPPLES; k += 1) {
          const age = this.ripples[k * 3 + 2]!;
          if (age > 3) continue;
          const dX = X - this.ripples[k * 3]!;
          const dZ = Z - this.ripples[k * 3 + 1]!;
          const dist = Math.sqrt(dX * dX + dZ * dZ);
          const q = (dist - age * 1.1) / 0.28;
          hv += 1.6 * Math.exp(-age * 0.9 - q * q);
        }
        // Moon path and beam footprint.
        const mdx = (x + 0.5 - this.mx) / pathW;
        const mp = glitter * Math.exp(-mdx * mdx);
        const dX = X - this.Xl;
        const dZ = Z - this.Zl;
        const dist = Math.sqrt(dX * dX + dZ * dZ);
        const brg = Math.atan2(dX, dZ);
        const bd = Math.abs(wrap(brg - b));
        const foot =
          bd < w * 1.6 ? (1 - bd / (w * 1.6)) * Math.exp(-dist / 9) * 1.4 : 0;
        // The lamp's own reflection: a column under the tower, widening.
        const rdx = (x + 0.5 - lampX) / (0.8 + 2.5 * d);
        const pool =
          0.35 * Math.exp(-dist / 1.2) +
          face * 0.5 * Math.exp(-dist / 4) +
          (0.3 + 0.4 * face) * Math.exp(-rdx * rdx) * (r > 2 ? 1 : 0);
        const lit =
          mp * (0.5 + 0.5 * noise2(x * 0.7, t * 3 + r, 9)) + foot + pool;
        const crest = hv / (amp + 0.2);
        const thr = 0.3 - 0.22 * d - 0.35 * Math.min(1, lit);
        let ch = SPACE;
        let col = WAVE[0]!;
        if (r === 0) {
          ch = C(lit > 0.25 ? "=" : "-");
          col = lit > 0.25 ? pick(BEAM, lit) : WAVE[2]!;
        } else if (crest > thr) {
          const c = clamp((crest - thr) / 0.6);
          ch =
            d < 0.3
              ? C(c < 0.5 ? "." : "-")
              : d < 0.62
                ? C(c < 0.45 ? "-" : "~")
                : C(c < 0.3 ? "-" : c < 0.7 ? "~" : "=");
          if (lit > 0.3) {
            col = pick(BEAM, clamp(lit * 0.8 + c * 0.2));
            if (rand() < SPARK_RATE) {
              ch = C(c > 0.5 ? "*" : "+");
              col = BEAM[BEAM.length - 1]!;
              sparks += 1;
            }
          } else {
            col = pick(WAVE, clamp(0.2 + 0.5 * c + lit + 0.2 * (1 - d)));
          }
        } else if (lit > 0.45 && hash2(x, y, Math.floor(t * 6)) < 0.25) {
          ch = C(".");
          col = pick(BEAM, lit * 0.7);
        }
        code[i] = ch;
        fg[i] = col;
        bg[i] = pick(
          SEA,
          0.12 +
            0.2 * (1 - d) * (1 - d) +
            glowRow +
            mp * 0.08 +
            Math.min(0.3, foot * 0.15 + pool * 0.2),
        );
      }
    }

    // 3. Rocks at the foot of the tower.
    const rockY0 = hy - Math.round(1 * s);
    const rockY1 = this.baseY + Math.round(1.5 * s);
    for (let y = rockY0; y <= rockY1 && y < H; y += 1) {
      const u = (y - rockY0) / Math.max(1, rockY1 - rockY0);
      const half = this.hwBase + 1.5 + 4.5 * s * u;
      for (
        let x = Math.floor(this.lx - half - 2);
        x <= this.lx + half + 2;
        x += 1
      ) {
        if (x < 0 || x >= W) continue;
        const dx = x + 0.5 - this.lx;
        const edge = half + (noise2(x * 0.5, y * 0.9, 61) - 0.5) * 3;
        if (Math.abs(dx) > edge) continue;
        const i = y * W + x;
        const lum = clamp(
          0.25 - dx / (half * 3) + 0.4 * (noise2(x * 0.9, y, 62) - 0.3),
        );
        code[i] = C(lum > 0.5 ? "#" : lum > 0.3 ? "%" : lum > 0.15 ? "&" : "^");
        fg[i] = pick(ROCK, lum + 0.15);
        bg[i] = ROCK[0]!;
        // Foam where the swell meets the rock.
        if (
          Math.abs(dx) > edge - 1.2 &&
          y >= hy &&
          noise2(x * 0.8, t * 2.2 + y, 63) < 0.35 + 0.2 * swell
        ) {
          code[i] = C(hash2(x, y, Math.floor(t * 5)) > 0.5 ? "*" : "~");
          fg[i] = WAVE[WAVE.length - 1]!;
        }
      }
    }

    // 4. The tower: body, gallery, lantern, cap.
    tower.fill(0);
    this.drawTower(face, sb);

    // 5. Vessels.
    let litVessels = 0;
    for (const v of this.vessels) {
      const r = sr / v.Z - 0.6;
      const row = Math.round(hy + r);
      const colX = Math.round(W / 2 + (v.X * this.f) / v.Z);
      const d = r / sr;
      const sprite = d > 0.5 ? BOAT_BIG : BOAT_SMALL;
      const h = sprite.length;
      const sw = sprite[0]!.length;
      const lit = v.lit;
      if (lit > 0.5) litVessels += 1;
      const hull = lit > 0 ? pick(BEAM, 0.35 + 0.65 * lit) : WAVE[3]!;
      for (let sy = 0; sy < h; sy += 1) {
        const yy = row - (h - 1) + sy;
        if (yy < hy || yy >= H) continue;
        const line = sprite[sy]!;
        for (let sx = 0; sx < sw; sx += 1) {
          const ch = line.charCodeAt(sx);
          if (ch === SPACE) continue;
          const xx = colX - Math.floor(sw / 2) + sx;
          if (xx < 0 || xx >= W) continue;
          const i = yy * W + xx;
          if (tower[i]) continue;
          code[i] = ch;
          fg[i] = hull;
        }
      }
      // Mast lamp.
      const ly = row - h;
      const lxp = colX - Math.floor(sw / 2) + sprite[0]!.indexOf("|");
      if (ly >= 0 && ly < H && lxp >= 0 && lxp < W && !tower[ly * W + lxp]) {
        code[ly * W + lxp] = C(".");
        fg[ly * W + lxp] = v.lamp;
      }
    }

    // 6. Count, then the HUD on top.
    let letters = 0;
    for (let i = 0; i < W * H; i += 1) if (code[i] !== SPACE) letters += 1;
    this.letters = letters;
    this.sparks = sparks;
    this.litVessels = litVessels;
    this.hud();

    for (let i = 0; i < W * H; i += 1)
      grid.setCode(i, code[i]!, fg[i]!, bg[i]!);
  }

  /** Horizontal sway at a row: pitch (grows with height) plus heave. */
  private swayAt(y: number): number {
    const t = this.t;
    const up = clamp((this.baseY - y) / (this.baseY - this.lampY + 1));
    return (
      up * (0.55 * Math.sin(t * 0.7) + 0.2 * Math.sin(t * 1.9 + 1)) +
      0.1 * Math.sin(t * 1.3)
    );
  }

  /** A stroke character along the ray (vx, vy) in square units, y down. */
  private stroke(vx: number, vy: number): number {
    const ax = Math.abs(vx);
    const ay = Math.abs(vy);
    if (ay < ax * 0.42) return STROKE_H;
    if (ax < ay * 0.42) return STROKE_V;
    return vx * vy > 0 ? STROKE_D : STROKE_A;
  }

  private put(x: number, y: number, ch: number, col: number, bgc = -1) {
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return;
    const i = y * this.W + x;
    this.code[i] = ch;
    this.fg[i] = col;
    if (bgc >= 0) this.bg[i] = bgc;
    this.tower[i] = 1;
  }

  private drawTower(face: number, sb: number): void {
    const { topY, baseY, hwTop, hwBase, s, t } = this;
    const bandH = Math.max(2, Math.round(2.6 * s));
    const span = baseY - topY;
    // Body.
    for (let y = topY; y <= baseY; y += 1) {
      const g = (y - topY) / span;
      const hw = hwTop + (hwBase - hwTop) * g;
      const cx = this.lx + this.swayAt(y);
      const red = Math.floor((y - topY + 1) / bandH) % 2 === 0;
      const ramp = red ? RED : WHITE;
      // Light spilling down from the gallery, plus the flare.
      const spill = 0.32 * Math.exp(-(y - topY) / (2.5 * s)) + face * 0.35;
      for (let x = Math.floor(cx - hw - 1); x <= Math.ceil(cx + hw); x += 1) {
        const dx = x + 0.5 - cx;
        const cover = clamp(hw - Math.abs(dx) + 0.5);
        if (cover <= 0.15) continue;
        const u = clamp(dx / hw, -1, 1);
        // Cylinder lit by the moon from the upper left, toward us.
        const nz = Math.sqrt(1 - u * u);
        const lam = clamp(-0.62 * u + 0.62 * nz);
        // The beam side warms a little.
        const beamSide = clamp(u * sb) * 0.18;
        let v =
          clamp(0.1 + 0.72 * lam + spill + beamSide) * (0.45 + 0.55 * cover);
        // Window and door.
        if (y === baseY && Math.abs(dx) < 1) {
          this.put(x, y, C("#"), LAMP[0]!, IRON[0]!);
          continue;
        }
        if (
          (y === topY + Math.round(5 * s) || y === topY + Math.round(10 * s)) &&
          Math.abs(dx - 0.6) < 0.6
        ) {
          this.put(x, y, C("#"), LAMP[1]!, IRON[0]!);
          continue;
        }
        // Brightness-ordered letters, shifting slowly per cell.
        const jitter =
          hash2(x, y, Math.floor(t * 1.5 + hash2(x, y, 8) * 4)) > 0.75 ? 1 : 0;
        const li = Math.min(
          LETTERS.length - 1,
          Math.max(0, Math.floor(v * LETTERS.length) - jitter),
        );
        v = clamp(v);
        this.put(x, y, LETTERS.charCodeAt(li), pick(ramp, v));
      }
    }
    // Gallery: a deck and a railing wider than the top of the tower.
    const cTop = this.lx + this.swayAt(topY - 1);
    const railW = hwTop + 1.6 * Math.max(0.8, s);
    const lampGlow = 0.55 + 0.45 * face;
    for (
      let x = Math.floor(cTop - railW);
      x <= Math.ceil(cTop + railW) - 1;
      x += 1
    ) {
      const dx = x + 0.5 - cTop;
      const lit = clamp(0.5 - dx / (railW * 2.5) + 0.25 * lampGlow);
      const post = Math.round(dx) % 2 === 0;
      this.put(
        x,
        topY - 1,
        C(post ? "|" : "-"),
        pick(IRON, lit + 0.2),
        IRON[0]!,
      );
      this.put(x, topY, C("="), pick(IRON, lit + 0.3), IRON[0]!);
    }
    // Lantern room: mullions, glass and a bright core.
    const lanTop = Math.round(this.lampY - 1 * s);
    const lanBot = topY - 2;
    const cL = this.lx + this.swayAt(this.lampY);
    const lw = hwTop - 0.6;
    for (let y = lanTop; y <= lanBot; y += 1) {
      for (let x = Math.floor(cL - lw); x <= Math.ceil(cL + lw) - 1; x += 1) {
        const dx = x + 0.5 - cL;
        const dy = (y + 0.5 - this.lampY) * 2;
        const edge = Math.abs(dx) > lw - 1;
        if (edge) {
          this.put(x, y, C("|"), IRON[2]!, IRON[0]!);
          continue;
        }
        const core = Math.exp(-(dx * dx + dy * dy) / 5) * lampGlow;
        const ch =
          core > 0.7
            ? C("@")
            : core > 0.45
              ? C("O")
              : core > 0.25
                ? C("o")
                : C(":");
        this.put(
          x,
          y,
          ch,
          pick(LAMP, core + 0.15),
          core > 0.5 ? LAMP[0]! : IRON[1]!,
        );
      }
    }
    // Cap: a dark dome with a vent and a spire.
    const capY = lanTop - 1;
    const cC = this.lx + this.swayAt(capY);
    const capW = hwTop + 0.4;
    for (let x = Math.floor(cC - capW); x <= Math.ceil(cC + capW) - 1; x += 1) {
      const dx = x + 0.5 - cC;
      const ch = dx < -capW + 1 ? C("/") : dx > capW - 1 ? C("\\") : C("#");
      this.put(x, capY, ch, pick(IRON, 0.45 - dx / (capW * 4)), IRON[0]!);
    }
    const domeW = capW * 0.5;
    for (
      let x = Math.floor(cC - domeW);
      x <= Math.ceil(cC + domeW) - 1;
      x += 1
    ) {
      const dx = x + 0.5 - cC;
      const ch = dx < -domeW + 1 ? C("/") : dx > domeW - 1 ? C("\\") : C("^");
      this.put(x, capY - 1, ch, pick(IRON, 0.5 - dx / (domeW * 4)), -1);
    }
    this.put(Math.floor(cC), capY - 2, C("|"), IRON[3]!, -1);
  }

  private hud(): void {
    const { W, H } = this;
    const m = Math.max(2, Math.round(W * 0.05));
    const top = Math.max(1, Math.round(H * 0.11));
    // Clear of the feathered bottom edge and the caption laid over it
    // (on phones the caption reaches the horizon: the block sits above it).
    const bottom =
      W < 100 ? this.hy - 4 : H - Math.max(2, Math.round(H * 0.22));
    const brg = Math.round(this.theta / DEG) % 360;
    this.text(m, top, "Fl W 5s 20m", HUD_HI);
    this.text(m, top + 1, `brg ${String(brg).padStart(3, "0")}`, HUD_HI, 4);
    const tag = "ascii.lighthouse";
    this.text(W - m - tag.length, top, tag, HUD_HI, 6);
    this.text(
      m,
      bottom - 2,
      `vessels ${this.litVessels}/${this.vessels.length}`,
      HUD_HI,
      8,
    );
    this.text(m, bottom - 1, `letters ${this.letters}`, HUD_HI, 8);
    this.text(m, bottom, `sparks ${this.sparks}`, HUD_HI, 7);
  }

  /** HUD text; the first `dim` characters (the label) are muted. */
  private text(x: number, y: number, s: string, col: number, dim = 0) {
    if (y < 0 || y >= this.H) return;
    // A one-cell clearing round the text keeps it legible over the waves.
    for (let k = -1; k <= s.length; k += 1) {
      const xx = x + k;
      if (xx >= 0 && xx < this.W) this.code[y * this.W + xx] = SPACE;
    }
    for (let k = 0; k < s.length; k += 1) {
      const xx = x + k;
      if (xx < 0 || xx >= this.W) continue;
      const i = y * this.W + xx;
      this.code[i] = s.charCodeAt(k);
      this.fg[i] = k < dim ? HUD_DIM : col;
    }
  }
}

const lighthouse: SceneDef = {
  id: "lighthouse",
  title: "Lighthouse",
  caption:
    "A red and cream lighthouse made of letters sweeps its beam over a purple night sea under a crescent moon, lighting small boats as it passes.",
  physics: [
    "Beam: a ray fan with linear angular falloff, intensity·(1 − Δθ/width), projected with depth tilt; flares when it faces you, hides behind the tower.",
    "Sea: a sine + noise heightfield in perspective; crests become dashes and ~= that grow toward the viewer.",
    "Light: moon path and beam footprint on the water; about 5% of lit cells spark each frame; boats in the beam light up.",
    "Tower: letters chosen by brightness on a lit cylinder (moon + lamp), swaying a fraction of a cell.",
  ],
  hint: "click the sea to splash, hover to steer the beam",
  colors: palette.colors,
  frame: "crt",
  params: [
    {
      key: "beamSpeed",
      label: "beam speed",
      min: 0,
      max: 3,
      step: 0.05,
      value: 1,
    },
    {
      key: "beamWidth",
      label: "beam width",
      min: 2,
      max: 24,
      step: 0.5,
      value: 11,
    },
    { key: "swell", label: "swell", min: 0, max: 2.5, step: 0.05, value: 1 },
    {
      key: "glitter",
      label: "glitter",
      min: 0,
      max: 1,
      step: 0.01,
      value: 0.6,
    },
  ],
  fps: 30,
  create: (params) => new LighthouseScene(params),
};

export default lighthouse;

// Currents: a chrome ball rolls up a sea of parallel lines that recede to
// the horizon. Everything is drawn on a braille sub-pixel canvas (2×4 dots a
// cell): the lines are projected polylines over a gently swelling terrain,
// shoved aside around the ball by a smooth flow field; the ball is shaded
// per dot from its normal (diffuse key light, sharp specular, a reflected
// environment of sky, horizon band and the lit lines). The terrain pulses on
// every beat at 125 bpm, locked to the music's audio clock when it plays.
import type { AsciiGrid } from "@/components/ascii/engine/grid";
import type { AsciiScene, PointerInput } from "@/components/ascii/engine/scene";
import { BPM } from "@/lib/sound/groove";
import { SceneColors, bayer8, clamp, pick } from "./kit";
import type { BeatClock, SceneDef, SceneParams } from "./types";

const pal = new SceneColors();
// Line field: deep violet → lilac → near white.
const VIO = pal.ramp(
  [
    "#120b24",
    "#251649",
    "#3b2572",
    "#573598",
    "#7348b8",
    "#9062d2",
    "#ad84e4",
    "#caa9f3",
    "#e6d2fc",
  ],
  14,
);
// Lines caught in the ball's glow.
const WARM = pal.ramp(
  ["#2c1016", "#5a2219", "#923a1a", "#c9581e", "#ec832e", "#ffb45e", "#ffdca6"],
  8,
);
const RED = pal.ramp(
  ["#40101a", "#8a1424", "#cf1f33", "#ff4655", "#ff9a94"],
  6,
);
// Chrome: blue-black steel → silver → white.
const STEEL = pal.ramp(
  [
    "#0a0c15",
    "#1b1f31",
    "#2f354d",
    "#4a5270",
    "#6c7594",
    "#929ab6",
    "#bac0d6",
    "#dfe2ef",
    "#ffffff",
  ],
  14,
);
// Reflections of the horizon band and the lines (lilac), of the glow (orange).
const LILAC = pal.ramp(
  ["#261a45", "#45317c", "#6c52b0", "#957ad6", "#bea7ef", "#e4d8ff", "#faf6ff"],
  8,
);
const ORANGE = pal.ramp(
  ["#45190b", "#853513", "#c55c1d", "#ee8734", "#ffb468", "#ffe0b2"],
  6,
);
// Cell backgrounds under the ball: a dim orange pool.
const GLOW_BG = pal.ramp(
  ["#0b0608", "#170a0a", "#24100b", "#33170d", "#45200f", "#572a11"],
  6,
);
const HUD = pal.add("#857ea6");
const HUD_HI = pal.add("#f1ebff");

/**
 * Dot ranks: a cell shows the colour of its highest-ranked dot. Lines rank
 * 16..63 (violet < warm < red), the ball 64..111 by brightness first, so
 * the ball always covers lines and its brightest dot sets the cell colour.
 */
const L_VIO = 16;
const L_WARM = 32;
const L_RED = 48;
const BALL = 64;
const RANK_COLOR = new Uint8Array(128);
for (let l = 0; l < 16; l += 1) {
  const v = l / 15;
  RANK_COLOR[L_VIO + l] = pick(VIO, v);
  RANK_COLOR[L_WARM + l] = pick(WARM, v);
  RANK_COLOR[L_RED + l] = pick(RED, v);
  RANK_COLOR[BALL + l * 3] = pick(ORANGE, v);
  RANK_COLOR[BALL + l * 3 + 1] = pick(LILAC, v);
  RANK_COLOR[BALL + l * 3 + 2] = pick(STEEL, v);
}
const level = (v: number) => (v <= 0 ? 0 : v >= 1 ? 15 : Math.floor(v * 15.99));

/** Braille dot bits by (row * 2 + column) inside a cell. */
const BITS = [0x01, 0x08, 0x02, 0x10, 0x04, 0x20, 0x40, 0x80];

const DT = 1 / 60;
/** Ball distance from the camera, radius, camera height (world units). */
const ZB = 5;
const R = 0.36;
const CAM_H = 1;
const Z_FAR = 30;
/** Mirror-space height of the horizon in the ball's reflection. */
const HORIZON = 0.22;
/** Spacing between lines and how far either side of the camera they run. */
const SPACING = 0.16;
const Z_COVER = 14;
/** How far the pointer can steer the ball sideways. */
const LANE = 1.4;
const TRAIL = 512;
const MAX_RIPPLES = 4;

class Sim {
  cols = 0;
  rows = 0;
  W = 0;
  H = 0;
  t = 0;
  travel = 0;
  bx = 0;
  bvx = 0;
  /** Extra kick from a click, decaying. */
  kickExtra = 0;
  wasDown = false;
  /** Current beat position (beats since bar 1, beat 1). */
  beat = 0;
  trail = new Float32Array(TRAIL);
  head = 0;
  /** Ripples: world z, world x, age (s); age < 0 is unused. */
  rip = new Float32Array(MAX_RIPPLES * 3).fill(-1);
  ripNext = 0;
  pix = new Uint8Array(0);
  acc = 0;
  lines = 0;

  constructor(cols: number, rows: number) {
    this.resize(cols, rows);
    for (let k = 0; k < MAX_RIPPLES; k += 1) this.rip[k * 3 + 2] = -1;
  }

  resize(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
    this.W = cols * 2;
    this.H = rows * 4;
    this.pix = new Uint8Array(this.W * this.H);
  }

  step(p: SceneParams, pointer: PointerInput | null) {
    const speed = p.speed ?? 2.4;
    this.t += DT;
    const t = this.t;
    const target =
      pointer?.active === true
        ? clamp((pointer.x / this.cols - 0.5) * 2.2, -1, 1) * LANE
        : LANE * (0.5 * Math.sin(t * 0.23) + 0.18 * Math.sin(t * 0.61 + 1));
    this.bvx += ((target - this.bx) * 10 - this.bvx * 5.5) * DT;
    this.bx += this.bvx * DT;
    this.travel += speed * DT * (1 + 0.4 * this.kickExtra);
    this.head = (this.head + 1) % TRAIL;
    this.trail[this.head] = this.bx;

    const down = pointer?.active === true && pointer.down === true;
    if (down && !this.wasDown) {
      this.kickExtra = 1;
      const k = this.ripNext;
      this.ripNext = (k + 1) % MAX_RIPPLES;
      this.rip[k * 3] = ZB + this.travel;
      this.rip[k * 3 + 1] = this.bx;
      this.rip[k * 3 + 2] = 0;
    }
    this.wasDown = down;
    this.kickExtra *= Math.exp(-DT * 3.2);
    for (let k = 0; k < MAX_RIPPLES; k += 1) {
      const a = this.rip[k * 3 + 2]!;
      if (a >= 0) this.rip[k * 3 + 2] = a > 6 ? -1 : a + DT;
    }
  }

  /** Ball x a given distance behind it (from the trail of past steps). */
  trailX(behind: number, speed: number): number {
    const steps = Math.min(TRAIL - 1, Math.max(0, behind / (speed * DT)));
    const i = Math.floor(steps);
    const f = steps - i;
    const a = this.trail[(this.head - i + TRAIL) % TRAIL]!;
    const b = this.trail[(this.head - i - 1 + TRAIL) % TRAIL]!;
    return a + (b - a) * f;
  }

  /** Kick envelope: 1 + decaying pulse after each beat, bigger on bar one. */
  kick(): number {
    const b = this.beat;
    const n = Math.floor(b);
    const env = Math.exp(-(b - n) * 3);
    const down = ((n % 4) + 4) % 4 === 0;
    return 1 + (down ? 0.45 : 0.25) * env + 0.6 * this.kickExtra;
  }

  /** Terrain height at world (x, zw), before the ball's displacement. */
  height(x: number, zw: number, amp: number): number {
    let h =
      0.1 * Math.sin(0.55 * zw + 1.6 * Math.sin(0.4 * x + 0.17 * zw)) +
      0.05 * Math.sin(1.1 * zw - 1.3 * x + 1.1) +
      0.04 * Math.sin(0.9 * x + 2.3 + 0.3 * zw);
    h *= amp;
    for (let k = 0; k < MAX_RIPPLES; k += 1) {
      const age = this.rip[k * 3 + 2]!;
      if (age < 0) continue;
      const d = Math.hypot(zw - this.rip[k * 3]!, x - this.rip[k * 3 + 1]!);
      const u = d - 3.4 * age;
      if (u < -2 || u > 2) continue;
      h +=
        0.16 *
        Math.exp(-age * 1.1) *
        Math.exp(-(u * u) / 0.35) *
        Math.sin(u * 7);
    }
    return h;
  }

  plot(x: number, y: number, rank: number) {
    const px = x | 0;
    const py = y | 0;
    if (px < 0 || py < 0 || px >= this.W || py >= this.H) return;
    const i = py * this.W + px;
    if (rank > this.pix[i]!) this.pix[i] = rank;
  }

  draw(grid: AsciiGrid, p: SceneParams) {
    const { W, H, cols, rows } = this;
    const pix = this.pix;
    pix.fill(0);
    const speed = p.speed ?? 2.4;
    const push = p.push ?? 1;
    const kick = this.kick();
    const amp = (p.swell ?? 1) * kick;
    const pulse = kick - 1; // 0 .. ~1

    const horY = H * 0.2;
    const groundY = H * 0.73;
    const f = ((groundY - horY) * ZB) / CAM_H;
    const camX = this.bx * 0.6;
    const cxS = W / 2;
    const proj = (x: number, z: number) => cxS + (f * (x - camX)) / z;
    const projY = (y: number, z: number) => horY + (f * (CAM_H - y)) / z;

    // Ball on the terrain, bobbing a little with the kick.
    const hb = this.height(this.bx, ZB + this.travel, amp);
    const ballY = R + hb + 0.05 * pulse;
    const bcx = proj(this.bx, ZB);
    const bcy = projY(ballY, ZB);
    const br = (f * R) / ZB;
    const glowY = projY(hb, ZB);

    // --- the line field -------------------------------------------------
    const zNear = Math.max(0.5, (f * CAM_H) / (H - horY + 40));
    const xMax = (W / 2 / f) * Z_COVER;
    const k0 = Math.floor((camX - xMax) / SPACING);
    const k1 = Math.ceil((camX + xMax) / SPACING);
    this.lines = k1 - k0 + 1;
    const a2 = (1.3 * R * push) ** 2;
    for (let k = k0; k <= k1; k += 1) {
      const X = k * SPACING;
      const dx0 = X - this.bx;
      const side = dx0 > 0 || (dx0 === 0 && (k & 1) === 0) ? 1 : -1;
      let prevX = 0;
      let prevY = 0;
      let has = false;
      for (let z = zNear; z < Z_FAR; z *= 1.035) {
        const zw = z + this.travel;
        // Flow around the ball: lateral distance d → √(d² + a²·g), where g
        // peaks at the ball and decays ahead (short) and behind (a wake).
        const dz = z - ZB;
        const g =
          dz > 0
            ? Math.exp(-((dz / (2.4 * R)) ** 2))
            : Math.exp(-((dz / (4 * R)) ** 2));
        const d = Math.sqrt(dx0 * dx0 + a2 * g);
        const x = this.bx + side * d;
        const open = Math.sqrt(a2 * g);
        // The shoved lines pile up into a ridge hugging the ball.
        const ridge =
          g > 0.01
            ? 0.5 * R * g * Math.exp(-(((d - open) / (0.55 * R)) ** 2))
            : 0;
        const h = this.height(x, zw, amp) + ridge * push;
        const sx = proj(x, z);
        const sy = projY(h, z);
        if (has)
          this.segment(
            prevX,
            prevY,
            sx,
            sy,
            z,
            x,
            zw,
            h,
            amp,
            pulse,
            bcx,
            glowY,
            br,
          );
        prevX = sx;
        prevY = sy;
        has = true;
      }
    }

    // --- the red track: the ball's trail behind it, its heading ahead ----
    let rx = 0;
    let ry = 0;
    for (let z = zNear; z < ZB + 16; z *= 1.03) {
      const x = z < ZB ? this.trailX(ZB - z, speed) : this.bx;
      const h = this.height(x, z + this.travel, amp);
      const sx = proj(x, z);
      const sy = projY(h, z);
      if (z > zNear) {
        const fade = z < ZB ? 1 : 1 - (z - ZB) / 16;
        const rank = L_RED + level(fade * (0.7 + 0.3 * pulse));
        this.line(rx, ry, sx, sy, rank, 0.3 + fade);
        // Thicker close to the camera.
        if (z < ZB - 0.3) this.line(rx + 1, ry, sx + 1, sy, rank - 2, 1);
      }
      rx = sx;
      ry = sy;
    }

    // --- the chrome ball -------------------------------------------------
    this.ball(bcx, bcy, br, pulse);

    // --- compose cells ---------------------------------------------------
    const gx0 = bcx / 2;
    const gy0 = glowY / 4;
    const grx = (br * 1.5) / 2;
    const gry = (br * 0.4) / 4;
    const glowK = 0.6 + 0.3 * pulse;
    for (let cy = 0; cy < rows; cy += 1) {
      for (let cx = 0; cx < cols; cx += 1) {
        let bits = 0;
        let best = 0;
        const base = cy * 4 * W + cx * 2;
        for (let d = 0; d < 8; d += 1) {
          const r = pix[base + (d >> 1) * W + (d & 1)]!;
          if (r) {
            bits |= BITS[d]!;
            if (r > best) best = r;
          }
        }
        const ex = (cx + 0.5 - gx0) / grx;
        const ey = (cy + 0.5 - gy0) / gry;
        const gv = Math.exp(-(ex * ex + ey * ey)) * glowK;
        const bg = gv > 0.1 ? pick(GLOW_BG, gv) : 0;
        grid.setCode(
          cy * cols + cx,
          bits ? 0x2800 + bits : 32,
          bits ? RANK_COLOR[best]! : 0,
          bg,
        );
      }
    }
    this.hud(grid);
  }

  /** One line segment between projected samples, with its brightness. */
  segment(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    z: number,
    wx: number,
    zw: number,
    h: number,
    amp: number,
    pulse: number,
    bcx: number,
    glowY: number,
    br: number,
  ) {
    const { W, H } = this;
    if ((x0 < 0 && x1 < 0) || (x0 >= W && x1 >= W)) return;
    if ((y0 < 0 && y1 < 0) || (y0 >= H && y1 >= H)) return;
    // Depth fade, crests brighter, and slow bright pulses flowing toward us.
    const depth = clamp(1 - (z - 4) / (Z_FAR - 4)) ** 1.6;
    const crest = clamp(0.5 + h / (0.45 * Math.max(0.3, amp)));
    const flow = Math.sin(zw * 0.9 - wx * 1.7 + this.t * 0.6);
    const flash = flow > 0.85 ? (flow - 0.85) * 4 : 0;
    const v = clamp(
      depth * (0.32 + 0.5 * crest + flash * 0.5) * (0.85 + 0.35 * pulse),
    );
    const wxp = ((x0 + x1) / 2 - bcx) / (br * 2.4);
    const wyp = ((y0 + y1) / 2 - glowY) / (br * 0.75);
    const warm = Math.exp(-(wxp * wxp + wyp * wyp));
    const rank =
      warm > 0.3
        ? L_WARM + level(clamp(v * 0.6 + warm * 0.6))
        : L_VIO + level(v);
    // Far away, dots thin out instead of merging into a solid sheet.
    this.line(x0, y0, x1, y1, rank, 0.2 + 1.1 * depth);
  }

  /** DDA line; `keep` < 1 drops that share of dots by ordered dither. */
  line(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    rank: number,
    keep: number,
  ) {
    const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)));
    const sx = n ? (x1 - x0) / n : 0;
    const sy = n ? (y1 - y0) / n : 0;
    for (let i = 0; i <= n; i += 1) {
      const px = x0 + sx * i;
      const py = y0 + sy * i;
      if (keep < 1 && keep < bayer8(px | 0, py | 0)) continue;
      this.plot(px, py, rank);
    }
  }

  /** The chrome sphere: reflection of sky, horizon and lines, plus a key light. */
  ball(cx: number, cy: number, r: number, pulse: number) {
    const { W, H, pix } = this;
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(W - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(H - 1, Math.ceil(cy + r));
    // Key light from the upper left, a little in front.
    const lx = -0.5;
    const ly = 0.62;
    const lz = 0.6;
    const ll = Math.hypot(lx, ly, lz);
    const Lx = lx / ll;
    const Ly = ly / ll;
    const Lz = lz / ll;
    const roll = this.bx * 0.8;
    for (let py = y0; py <= y1; py += 1) {
      for (let px = x0; px <= x1; px += 1) {
        const nx = (px + 0.5 - cx) / r;
        const ny = -(py + 0.5 - cy) / r;
        const rr = nx * nx + ny * ny;
        if (rr >= 1) continue;
        const i = py * W + px;
        pix[i] = 0;
        const nz = Math.sqrt(1 - rr);
        // Mirror direction of the view ray.
        const rx = 2 * nz * nx;
        const ry = 2 * nz * ny;
        const rz = 2 * nz * nz - 1;
        let env: number;
        let cls: number; // 0 orange, 1 lilac, 2 steel
        // The horizon sits a little above the mirror's equator (the camera
        // looks down at the ball), so it bends into an arc.
        const above = ry - HORIZON;
        if (above > 0) {
          // Sky: brightest just over the horizon, deep toward the zenith.
          const band = Math.exp(-above / 0.09);
          env = 0.2 + 0.25 * (1 - above) + 0.75 * band;
          cls = band > 0.4 ? 1 : 2;
        } else {
          // Ground: the line field, stripes converging toward the horizon.
          const s = 1 / (HORIZON - ry + 0.05);
          const u = rx * s * 1.6 + roll;
          const c = Math.cos(u * Math.PI);
          const c4 = c * c * c * c;
          const stripe = c4 * c4;
          const near = Math.min(1, -above * 3);
          const under =
            Math.exp(-((ry + 0.85) * (ry + 0.85)) / 0.08) *
            (rz < 0.3 ? 1 : 0.5);
          env =
            0.05 +
            0.75 * stripe * near +
            0.5 * Math.exp(above / 0.05) +
            0.8 * under;
          cls = under > 0.3 ? 0 : 1;
        }
        // Fresnel: the rim mirrors more.
        const fres = 0.75 + 0.25 * (1 - nz);
        const dif = Math.max(0, nx * Lx + ny * Ly + nz * Lz);
        let sp = Math.max(0, rx * Lx + ry * Ly + rz * Lz);
        sp *= sp; // ^2
        sp *= sp; // ^4
        sp *= sp; // ^8
        sp *= sp; // ^16
        sp *= sp; // ^32
        const spec = sp * 1.8;
        let b = env * fres * 0.85 + 0.16 * dif + spec + 0.08 * pulse;
        if (spec > 0.25) cls = 2;
        const rim = rr > 0.9;
        if (rim) b = Math.max(b, 0.22);
        if (!rim && b < bayer8(px, py) * 0.85 + 0.06) continue;
        b = clamp(b);
        pix[i] = BALL + level(b) * 3 + cls;
      }
    }
  }

  hud(grid: AsciiGrid) {
    const { cols, rows } = this;
    const n = Math.floor(this.beat);
    const bar = Math.floor(n / 4) + 1;
    const beat = (((n % 4) + 4) % 4) + 1;
    const hot = this.beat - n < 0.18;
    // Inside the band's feathered edges (the page fades over the top and
    // bottom fifth, and the caption sits over the lower edge).
    const top = Math.round(rows * 0.22);
    const bottom = Math.round(rows * 0.7);
    let x = 2;
    x = this.text(grid, x, top, `${BPM} bpm`, HUD);
    x = this.text(grid, x + 2, top, `bar ${bar}`, HUD);
    this.text(grid, x + 2, top, `beat ${beat}`, hot ? HUD_HI : HUD);
    const tag = "currents";
    this.text(grid, cols - 2 - tag.length, top, tag, HUD_HI);
    this.text(grid, 2, bottom, `lines ${this.lines}`, HUD);
  }

  text(grid: AsciiGrid, x: number, y: number, s: string, color: number) {
    const { cols, rows } = this;
    if (y < 0 || y >= rows) return x;
    for (let k = 0; k < s.length; k += 1) {
      const cx = x + k;
      if (cx < 0 || cx >= cols) continue;
      grid.setCode(y * cols + cx, s.charCodeAt(k), color, 0);
    }
    return x + s.length;
  }
}

const WARM_STEPS = 240;
/** The static frame sits just after a bar-one downbeat. */
const STATIC_BEAT = 0.06;

/** Plugged by the client into the music's audio clock (see InterludeLive). */
const clock: BeatClock = { beat: null };

function create(params: SceneParams): AsciiScene {
  let sim: Sim | null = null;
  const ensure = (grid: AsciiGrid) => {
    if (!sim || sim.cols !== grid.cols || sim.rows !== grid.rows) {
      sim = new Sim(grid.cols, grid.rows);
      for (let k = 0; k < WARM_STEPS; k += 1) sim.step(params, null);
    }
    return sim;
  };
  return {
    init(grid) {
      sim = null;
      ensure(grid);
    },
    update(grid, _time, dtMs, pointer) {
      const s = ensure(grid);
      s.acc += Math.min(Math.max(dtMs, 0), 100) / 1000;
      while (s.acc >= DT) {
        s.step(params, pointer);
        s.acc -= DT;
      }
      // The music's clock when it plays, so the pulse lands on the kick;
      // otherwise the scene keeps its own time at the same tempo.
      const heard = clock.beat?.() ?? null;
      s.beat = heard ?? ((s.t - WARM_STEPS * DT) * BPM) / 60;
      s.draw(grid, params);
    },
    staticFrame(grid) {
      const s = new Sim(grid.cols, grid.rows);
      for (let k = 0; k < WARM_STEPS; k += 1) s.step(params, null);
      s.beat = STATIC_BEAT;
      s.draw(grid, params);
    },
  };
}

const currents: SceneDef = {
  id: "currents",
  title: "Currents",
  caption:
    "A chrome ball rolls up a sea of violet lines receding to the horizon, shoving them aside, with a red track behind it and an orange glow beneath; the lines pulse on every beat.",
  physics: [
    "Lines are projected polylines over a swelling terrain: x' = f·(x − cam)/z, y' = horizon + f·(h_cam − y)/z.",
    "Around the ball the lateral gap d becomes √(d² + a²·g(z)), g a short bow wave ahead and a long wake behind.",
    "Chrome: mirror ray r = v − 2(v·n)n samples sky, horizon band and line field; plus n·l diffuse and (r·l)³² specular.",
    "Kick envelope 1 + 0.25·e^(−3·beat) (stronger on bar one) scales the terrain, read from the music's audio clock.",
    "Braille dots give 2×4 sub-pixels a cell; each cell takes its brightest dot's colour.",
  ],
  hint: "hover to steer, click to kick",
  colors: pal.colors,
  fps: 30,
  clock,
  params: [
    {
      key: "speed",
      label: "roll speed",
      min: 0.5,
      max: 5,
      step: 0.1,
      value: 2.4,
    },
    { key: "swell", label: "swell", min: 0, max: 2.5, step: 0.05, value: 1 },
    { key: "push", label: "bow wave", min: 0, max: 2, step: 0.05, value: 1 },
  ],
  create,
};

export default currents;

/** Exposed for tests. */
export { Sim as CurrentsSim };

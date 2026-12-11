// Kelp reef: an underwater diorama. A boids school, Verlet kelp stalks,
// a pulsing jellyfish with trailing tentacles, rising bubbles and a
// rippling surface, lit by swaying god rays and caustics on the sand.
//
// World units: x in cells, y in half-rows ("pixels"), so space is square
// (a cell is 0.6em × 1.2em). Everything steps at a fixed 1/60 s.
import type { AsciiGrid } from "@/components/ascii/engine/grid";
import type { AsciiScene, PointerInput } from "@/components/ascii/engine/scene";
import {
  SceneColors,
  CH,
  bayer8,
  clamp,
  fbm,
  hash2,
  hud,
  hudRow,
  noise2,
  pick,
  rng,
} from "./kit";
import type { SceneDef, SceneParams } from "./types";

// ---------------------------------------------------------------- palette
const pal = new SceneColors();
/** Water body, deep navy → teal → aqua (used as cell background). */
const WATER = pal.ramp(
  ["#02060f", "#051325", "#08243c", "#0c3a54", "#125a6c", "#21808c", "#3fa6a8"],
  18,
);
/** Suspended specks and ray dust, dim → bright. */
const DUST = pal.ramp(["#1d4a60", "#3f8a98", "#7cc6c6", "#c4efe6"], 6);
/** Surface band, underside of the waves. */
const SURF = pal.ramp(["#1f6f80", "#3fa5ad", "#7fd6d0", "#d8fff4"], 5);
const SAND_BG = pal.ramp(["#3a3226", "#261f18", "#16120e"], 3);
const SAND = pal.ramp(
  ["#5e5140", "#8b7a5e", "#c2ad86", "#ecdcb2", "#fff6da"],
  6,
);
const ROCK_BG = pal.add("#0b1418");
const ROCK = pal.ramp(["#1a2a30", "#2b4446", "#476556", "#7c9a78"], 4);
const CORAL_PINK = pal.ramp(["#8a3150", "#d9587e", "#ff9ab4"], 3);
const CORAL_ORANGE = pal.ramp(["#8f3d1e", "#e2733a", "#ffb070"], 3);
const KELP = pal.ramp(
  ["#1b2e14", "#2f4a1a", "#4c6a22", "#6f8a2c", "#9aae3e", "#c4cf62"],
  7,
);
const FISH = [
  pal.ramp(["#8a4a1c", "#f08a2c", "#ffc078"], 3), // orange
  pal.ramp(["#8a7a22", "#f2d23a", "#fff19a"], 3), // yellow
  pal.ramp(["#3c5672", "#8fb4d4", "#e2f0ff"], 3), // silver-blue
] as const;
const JELLY = pal.ramp(
  ["#6a3a8e", "#a75cc6", "#dc8ee0", "#f8bce8", "#fff2fb"],
  5,
);
const CORAL_VIOLET = [JELLY[1]!, JELLY[2]!, JELLY[3]!] as const;
const HUD = DUST[1]!;
const BUBBLE = pal.ramp(["#5aa8b8", "#a6e6ec", "#f0ffff"], 3);

// ------------------------------------------------------------------ glyphs
const C = (s: string) => s.charCodeAt(0);
const SP = 32;
const FISH_R = [">", "<", ">"].map(C); // ><>  (tail … head)
const FISH_L = ["<", ">", "<"].map(C); // <><
const TANG_R = ["(", "°", ">"].map(C);
const TANG_L = ["<", "°", ")"].map(C);
const STEP = 1 / 60;

interface Params {
  current: number;
  cohesion: number;
  speed: number;
  light: number;
}
export const read = (p: SceneParams): Params => ({
  current: clamp(p.current ?? 1, 0, 3),
  cohesion: clamp(p.cohesion ?? 1, 0, 3),
  speed: clamp(p.speed ?? 1, 0.2, 3),
  light: clamp(p.light ?? 1, 0, 2),
});

const MAX_BUBBLES = 220;
const KELP_SEG = 2; // rest length of one kelp segment, px (= one row)
const TENT = 5; // jellyfish tentacles
const TENT_N = 11; // nodes per tentacle
/** Fish swim in four schools; each school is one species. */
const SCHOOLS = 4;
const SCHOOL_SPECIES = [0, 1, 2, 0] as const;

export class Reef {
  readonly cols: number;
  readonly rows: number;
  private readonly hpx: number;
  private r: () => number;
  t = 0;

  // terrain
  private floorTop: Float32Array; // per column, in rows
  private farTop: Float32Array; // distant reef ridge, in rows
  private solid: Int16Array; // first solid row per column
  private stCode: Uint16Array; // static overlay (rocks, coral): 0 = none
  private stFg: Uint8Array;
  private stBg: Uint8Array;
  private kind: Uint8Array; // 0 water, 1 sand, 2 rock, 3 coral
  private anemones: {
    x: number;
    row: number;
    w: number;
    col: readonly number[];
  }[] = [];
  private vents: { x: number; y: number; next: number }[] = [];

  // render buffers
  private code: Uint16Array;
  private fg: Uint8Array;
  private bg: Uint8Array;
  private lightMap: Float32Array; // 0..1 brightness of water per cell

  // surface heightfield (1D wave equation)
  private sh: Float32Array;
  private sv: Float32Array;

  // fish (boids)
  readonly nf: number;
  fx: Float32Array;
  fy: Float32Array;
  fvx: Float32Array;
  fvy: Float32Array;
  private fsp: Uint8Array;
  private fgrp: Uint8Array;
  private fear: Float32Array;
  private fax: Float32Array;
  private fay: Float32Array;

  // kelp (Verlet chains)
  private nk: number;
  private kn: Int32Array; // nodes per stalk
  private koff: Int32Array; // first node index
  private kback: Uint8Array; // background layer
  kx: Float32Array;
  ky: Float32Array;
  private kpx: Float32Array;
  private kpy: Float32Array;

  // jellyfish
  jx = 0;
  jy = 0;
  jvx = 0;
  jvy = 0;
  private jphase = 0;
  private jscale = 1;
  private tx: Float32Array;
  private ty: Float32Array;
  private tpx: Float32Array;
  private tpy: Float32Array;

  // bubbles
  private bx: Float32Array;
  private by: Float32Array;
  private bvy: Float32Array;
  private bx0: Float32Array;
  private bph: Float32Array;
  private bsz: Float32Array;
  private by0: Float32Array;
  private bpop: Int8Array; // >0: popping frames left, 0 alive/dead per balive
  private balive: Uint8Array;

  // marine snow
  private ns: number;
  private sx: Float32Array;
  private sy: Float32Array;

  constructor(cols: number, rows: number, seed: number) {
    this.cols = cols;
    this.rows = rows;
    this.hpx = rows * 2;
    this.r = rng(seed);
    const r = this.r;
    const n = cols * rows;
    this.code = new Uint16Array(n);
    this.fg = new Uint8Array(n);
    this.bg = new Uint8Array(n);
    this.lightMap = new Float32Array(n);
    this.stCode = new Uint16Array(n);
    this.stFg = new Uint8Array(n);
    this.stBg = new Uint8Array(n);
    this.kind = new Uint8Array(n);
    this.floorTop = new Float32Array(cols);
    this.farTop = new Float32Array(cols);
    this.solid = new Int16Array(cols);
    this.sh = new Float32Array(cols);
    this.sv = new Float32Array(cols);
    this.buildTerrain(seed);

    // fish: scaled to the stage area
    const nf = Math.round(clamp((cols * rows) / 90, 40, 70));
    this.nf = nf;
    this.fx = new Float32Array(nf);
    this.fy = new Float32Array(nf);
    this.fvx = new Float32Array(nf);
    this.fvy = new Float32Array(nf);
    this.fsp = new Uint8Array(nf);
    this.fgrp = new Uint8Array(nf);
    this.fear = new Float32Array(nf);
    this.fax = new Float32Array(nf);
    this.fay = new Float32Array(nf);
    const midY = this.midDepth();
    for (let i = 0; i < nf; i += 1) {
      const g = i % SCHOOLS;
      const sp = SCHOOL_SPECIES[g as 0 | 1 | 2 | 3];
      this.fgrp[i] = g;
      this.fsp[i] = sp;
      const cx = cols * (0.14 + (0.72 * g) / (SCHOOLS - 1));
      this.fx[i] = cx + (r() - 0.5) * cols * 0.16;
      this.fy[i] = midY + (r() - 0.5) * this.hpx * 0.24;
      const a = (r() - 0.5) * 0.8 + (sp === 1 ? Math.PI : 0);
      this.fvx[i] = Math.cos(a) * 6;
      this.fvy[i] = Math.sin(a) * 3;
    }

    // kelp: a forest of 7–18 stalks anchored to the sand
    const nk = Math.round(clamp(cols / 9, 7, 18));
    this.nk = nk;
    this.kn = new Int32Array(nk);
    this.koff = new Int32Array(nk);
    this.kback = new Uint8Array(nk);
    const anchors: number[] = [];
    let total = 0;
    for (let k = 0; k < nk; k += 1) {
      const x = Math.round(
        clamp(
          ((k + 0.5) / nk) * cols + (r() - 0.5) * (cols / nk) * 0.7,
          2,
          cols - 3,
        ),
      );
      anchors.push(x);
      const floorPx = this.floorTop[x]! * 2;
      const back = k % 2 === 1 ? 1 : 0;
      this.kback[k] = back;
      const h = (floorPx - 10) * (back ? 0.6 + r() * 0.3 : 0.62 + r() * 0.3);
      const nodes = Math.max(6, Math.round(h / KELP_SEG));
      this.kn[k] = nodes;
      this.koff[k] = total;
      total += nodes;
    }
    this.kx = new Float32Array(total);
    this.ky = new Float32Array(total);
    this.kpx = new Float32Array(total);
    this.kpy = new Float32Array(total);
    for (let k = 0; k < nk; k += 1) {
      const x = anchors[k]!;
      const base = this.floorTop[x]! * 2 + 0.5;
      for (let j = 0; j < this.kn[k]!; j += 1) {
        const i = this.koff[k]! + j;
        this.kx[i] = this.kpx[i] = x + 0.5;
        this.ky[i] = this.kpy[i] = base - j * KELP_SEG;
      }
    }

    // jellyfish
    this.jx = cols * 0.56;
    this.jy = this.hpx * 0.35;
    this.jphase = 0.3;
    const tn = TENT * TENT_N;
    this.tx = new Float32Array(tn);
    this.ty = new Float32Array(tn);
    this.tpx = new Float32Array(tn);
    this.tpy = new Float32Array(tn);
    for (let a = 0; a < TENT; a += 1) {
      for (let j = 0; j < TENT_N; j += 1) {
        const i = a * TENT_N + j;
        this.tx[i] = this.tpx[i] = this.jx + (a - (TENT - 1) / 2) * 1.2;
        this.ty[i] = this.tpy[i] = this.jy + 3 + j * 1.6;
      }
    }

    // bubbles
    this.bx = new Float32Array(MAX_BUBBLES);
    this.by = new Float32Array(MAX_BUBBLES);
    this.bvy = new Float32Array(MAX_BUBBLES);
    this.bx0 = new Float32Array(MAX_BUBBLES);
    this.bph = new Float32Array(MAX_BUBBLES);
    this.bsz = new Float32Array(MAX_BUBBLES);
    this.by0 = new Float32Array(MAX_BUBBLES);
    this.bpop = new Int8Array(MAX_BUBBLES);
    this.balive = new Uint8Array(MAX_BUBBLES);

    // marine snow
    this.ns = Math.round((cols * rows) / 70);
    this.sx = new Float32Array(this.ns);
    this.sy = new Float32Array(this.ns);
    for (let i = 0; i < this.ns; i += 1) {
      this.sx[i] = r() * cols;
      this.sy[i] = 4 + r() * (this.hpx - 4);
    }
  }

  private midDepth(): number {
    let f = 0;
    for (let x = 0; x < this.cols; x += 1) f += this.floorTop[x]!;
    f = (f / this.cols) * 2;
    return 4 + (f - 4) * 0.42;
  }

  /** Sand dunes, rocks, coral sprites and anemones, painted once. */
  private buildTerrain(seed: number) {
    const { cols, rows, r } = this;
    for (let x = 0; x < cols; x += 1) {
      // the seabed sits above the band's feathered lower edge
      this.floorTop[x] =
        rows * 0.86 -
        3.4 * fbm(x * 0.045, 1.7, 3, seed + 11) -
        0.9 * Math.sin(x * 0.07 + 1);
      // a hazy ridge of distant reef behind the kelp
      this.farTop[x] =
        rows * 0.6 -
        rows * 0.2 * fbm(x * 0.035, 4.2, 4, seed + 23) -
        1.2 * Math.sin(x * 0.11 + 2);
    }
    // rocks: half-ellipses sitting on the sand
    const rockTop = new Float32Array(cols).fill(1e9);
    const nRock = Math.max(2, Math.round(cols / 38));
    const rocks: { cx: number; rx: number }[] = [];
    for (let k = 0; k < nRock; k += 1) {
      const cx = ((k + 0.3 + r() * 0.4) / nRock) * cols;
      const rx = (5 + r() * 6) * clamp(cols / 132, 0.6, 1.2);
      const ry = 3 + r() * 2.5;
      rocks.push({ cx, rx });
      const base = this.floorTop[Math.round(clamp(cx, 0, cols - 1))]! + 1.2;
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x += 1) {
        if (x < 0 || x >= cols) continue;
        const u = (x + 0.5 - cx) / rx;
        if (u * u >= 1) continue;
        const top =
          base -
          ry * Math.sqrt(1 - u * u) * (0.85 + 0.3 * noise2(x * 0.5, k, seed));
        rockTop[x] = Math.min(rockTop[x]!, top);
      }
      this.vents.push({ x: cx + (r() - 0.5) * rx, y: 0, next: r() * 2 });
    }
    for (let x = 0; x < cols; x += 1) {
      const sand = this.floorTop[x]!;
      const rock = rockTop[x]!;
      const top = Math.min(sand, rock);
      const sRow = Math.floor(top + 0.5);
      this.solid[x] = sRow;
      for (let y = sRow; y < rows; y += 1) {
        if (y < 0) continue;
        const i = y * cols + x;
        if (
          rock < sand &&
          y < Math.floor(sand + 0.5) + 1 &&
          y >= Math.floor(rock + 0.5)
        ) {
          // rock body: lit from above, textured with dense glyphs
          this.kind[i] = 2;
          const depthIn = y - rock;
          const edge = hash2(x, y, seed + 3);
          const shade = clamp(0.85 - depthIn * 0.28 + (edge - 0.5) * 0.3);
          // stone texture: denser shading where the rock catches the light
          const tex = shade + (edge - 0.5) * 0.25;
          this.stCode[i] =
            depthIn < 0.7
              ? CH.lower
              : tex > 0.62
                ? CH.dark
                : tex > 0.38
                  ? CH.medium
                  : CH.light;
          this.stFg[i] = pick(ROCK, shade);
          this.stBg[i] = ROCK_BG;
        } else {
          this.kind[i] = 1;
        }
      }
    }
    for (const v of this.vents) {
      const x = Math.round(clamp(v.x, 0, cols - 1));
      v.x = x + 0.5;
      v.y = this.solid[x]! * 2;
    }

    // coral: branching antlers and brain mounds on sand or rock tops
    const nCoral = Math.max(6, Math.round(cols / 8));
    for (let k = 0; k < nCoral; k += 1) {
      const x0 = Math.round(((k + 0.2 + r() * 0.6) / nCoral) * cols);
      if (x0 < 1 || x0 >= cols - 1) continue;
      const hue = r();
      const ramp =
        hue < 0.4 ? CORAL_PINK : hue < 0.75 ? CORAL_ORANGE : CORAL_VIOLET;
      const type = r();
      const base = this.solid[x0]!;
      if (type < 0.5) {
        this.growBranch(x0, base - 1, 4 + Math.floor(r() * 4), 0, ramp, 0);
      } else if (type < 0.8) {
        // brain coral mound
        const w = 2 + Math.floor(r() * 2);
        for (let dx = -w; dx <= w; dx += 1) {
          const x = x0 + dx;
          if (x < 0 || x >= cols) continue;
          const h = Math.round(1.6 * Math.sqrt(1 - (dx / (w + 0.8)) ** 2));
          for (let dy = 1; dy <= h; dy += 1) {
            const y = this.solid[x]! - dy;
            if (y < 2) continue;
            const i = y * cols + x;
            const hh = hash2(x, y, seed + 9);
            this.stCode[i] = C(
              dy === h ? (hh < 0.5 ? "ᴖ" : "∩") : hh < 0.5 ? "@" : "§",
            );
            this.stFg[i] = ramp[dy === h ? 2 : 1]!;
            this.kind[i] = 3;
          }
        }
      } else {
        this.anemones.push({
          x: x0,
          row: this.solid[x0]! - 1,
          w: 2 + Math.floor(r() * 2),
          col: ramp,
        });
      }
    }
  }

  /** Recursive random-walk antler coral: '/', '|', '\' stems, 'o' tips. */
  private growBranch(
    x: number,
    y: number,
    len: number,
    dir: number,
    ramp: readonly number[],
    depth: number,
  ) {
    const { cols, r } = this;
    for (let s = 0; s < len; s += 1) {
      if (x < 0 || x >= cols || y < 3) return;
      const i = y * cols + x;
      this.stCode[i] = C(dir < 0 ? "\\" : dir > 0 ? "/" : "|");
      this.stFg[i] = ramp[depth > 0 ? 1 : 0]!;
      this.kind[i] = 3;
      if (depth < 2 && r() < 0.4) {
        this.growBranch(
          x + (dir <= 0 ? 1 : -1),
          y - 1,
          len - s - 1,
          dir <= 0 ? 1 : -1,
          ramp,
          depth + 1,
        );
      }
      y -= 1;
      x += dir;
      dir = r() < 0.5 ? 0 : dir === 0 ? (r() < 0.5 ? -1 : 1) : 0;
    }
    if (x >= 0 && x < cols && y >= 3) {
      const i = y * cols + x;
      this.stCode[i] = C(r() < 0.5 ? "o" : "°");
      this.stFg[i] = ramp[2]!;
      this.kind[i] = 3;
    }
  }

  /** Horizontal ocean current at a depth (px) and time, px/s². */
  private currentAt(x: number, y: number, p: Params): number {
    const depth = clamp(y / this.hpx);
    const n = noise2(this.t * 0.22 + x * 0.015, y * 0.035, 77) - 0.45;
    return p.current * (1.15 - 0.75 * depth) * (n * 105 + 10);
  }

  private spawnBubble(x: number, y: number, size: number) {
    for (let i = 0; i < MAX_BUBBLES; i += 1) {
      if (this.balive[i] || this.bpop[i]! > 0) continue;
      this.balive[i] = 1;
      this.bx[i] = this.bx0[i] = x;
      this.by[i] = this.by0[i] = y;
      this.bvy[i] = -2;
      this.bph[i] = this.r() * 6.28;
      this.bsz[i] = size;
      return;
    }
  }

  step(dt: number, p: Params, ptr: PointerInput) {
    this.t += dt;
    const { cols, hpx } = this;
    const px = ptr.x;
    const py = ptr.y * 2;
    const hasPtr = ptr.active;
    this.stepSurface();
    this.stepFish(dt, p, hasPtr, px, py);
    this.stepKelp(dt, p, hasPtr, px, py);
    this.stepJelly(dt, p, hasPtr, px, py);

    // vents release bubbles in short trains
    for (const v of this.vents) {
      v.next -= dt;
      if (v.next <= 0) {
        this.spawnBubble(
          v.x + (this.r() - 0.5) * 0.6,
          v.y,
          0.12 + this.r() * 0.25,
        );
        v.next = this.r() < 0.12 ? 1 + this.r() * 2 : 0.12 + this.r() * 0.2;
      }
    }
    if (ptr.down && hasPtr && this.r() < 0.7) {
      this.spawnBubble(
        px + (this.r() - 0.5) * 3,
        py + (this.r() - 0.5) * 3,
        0.1 + this.r() * 0.5,
      );
    }
    this.stepBubbles(dt, p);

    // marine snow drifts with the current and sinks slowly
    for (let i = 0; i < this.ns; i += 1) {
      const y = this.sy[i]!;
      this.sx[i] = this.sx[i]! + this.currentAt(this.sx[i]!, y, p) * 0.05 * dt;
      this.sy[i] = y + 0.9 * dt;
      if (this.sy[i]! > hpx) this.sy[i] = 4;
      if (this.sx[i]! < 0) this.sx[i] = this.sx[i]! + cols;
      if (this.sx[i]! >= cols) this.sx[i] = this.sx[i]! - cols;
    }
  }

  /** 1D wave equation on the surface, driven by noise and popping bubbles. */
  private stepSurface() {
    const { cols, sh, sv } = this;
    for (let x = 0; x < cols; x += 1) {
      const l = sh[x > 0 ? x - 1 : 0]!;
      const rr = sh[x < cols - 1 ? x + 1 : cols - 1]!;
      const f = (noise2(x * 0.12, this.t * 0.9, 5) - 0.5) * 0.02;
      sv[x] =
        (sv[x]! + 0.22 * (l + rr - 2 * sh[x]!) - 0.004 * sh[x]! + f) * 0.992;
    }
    for (let x = 0; x < cols; x += 1) sh[x] = clamp(sh[x]! + sv[x]!, -2, 2);
  }

  /** Boids: separation, alignment, cohesion, bounds, depth band, predator. */
  private stepFish(
    dt: number,
    p: Params,
    hasPtr: boolean,
    px: number,
    py: number,
  ) {
    const { nf, fx, fy, fvx, fvy, fgrp, fax, fay, fear, cols, hpx } = this;
    const ceil = hpx * 0.2; // stay below the band's feathered top
    const maxV = 11 * p.speed;
    const minV = 3.5 * p.speed;
    const midY = this.midDepth();
    const R = 11; // perception radius
    const RS = 3.8; // separation radius
    for (let i = 0; i < nf; i += 1) {
      const xi = fx[i]!;
      const yi = fy[i]!;
      let sx = 0;
      let sy = 0;
      let ax = 0;
      let ay = 0;
      let cx = 0;
      let cy = 0;
      let wsum = 0;
      for (let j = 0; j < nf; j += 1) {
        if (j === i) continue;
        // fish are long and thin: squash x so side-by-side neighbours count
        const dx = (fx[j]! - xi) * 0.55;
        const dy = fy[j]! - yi;
        const d2 = dx * dx + dy * dy;
        if (d2 > R * R) continue;
        const d = Math.sqrt(d2) + 1e-4;
        if (d < RS) {
          const s = (RS - d) / RS / d;
          sx -= dx * s;
          sy -= dy * s;
        }
        const w = fgrp[j] === fgrp[i] ? 1 : 0.02; // schools keep apart
        ax += fvx[j]! * w;
        ay += fvy[j]! * w;
        cx += dx * w;
        cy += dy * w;
        wsum += w;
      }
      let ex = 0;
      let ey = 0;
      if (wsum > 0) {
        ex +=
          (ax / wsum - fvx[i]!) * 2.4 + (cx / wsum / 0.55) * 0.55 * p.cohesion;
        ey += (ay / wsum - fvy[i]!) * 2.4 + (cy / wsum) * 0.55 * p.cohesion;
      }
      ex += sx * 26;
      ey += sy * 26;
      // soft walls: steer back before the edges; surface and sand
      const floorPx = this.floorTop[Math.round(clamp(xi, 0, cols - 1))]! * 2;
      if (xi < 4) ex += (4 - xi) * 4;
      if (xi > cols - 4) ex -= (xi - cols + 4) * 4;
      if (yi < ceil) ey += (ceil - yi) * 5;
      if (yi > floorPx - 8) ey -= (yi - floorPx + 8) * 5;
      // each school keeps its own depth and roams toward a slowly
      // migrating foraging spot, so the schools spread across the reef
      const g = fgrp[i]!;
      const gy = midY + (((g * 5) % SCHOOLS) / (SCHOOLS - 1) - 0.5) * hpx * 0.2;
      ey += (gy - yi) * 0.16;
      // each school owns a lane of the reef and drifts within it
      const lane = (g + 0.5) / SCHOOLS;
      const gx = cols * (lane + 0.1 * Math.sin(this.t * 0.07 + g * 1.7));
      ex += clamp((gx - xi) * 0.7, -16, 16);
      // wander, so the school never settles
      ex += (noise2(i * 3.1, this.t * 0.4, 21) - 0.5) * 14;
      ey += (noise2(i * 3.1, this.t * 0.4, 22) - 0.5) * 8;
      // predator: flee the pointer
      if (hasPtr) {
        const dx = xi - px;
        const dy = yi - py;
        const d = Math.sqrt(dx * dx * 0.5 + dy * dy) + 0.5;
        if (d < 16) {
          const s = ((16 - d) / 16) * 170;
          ex += (dx / d) * s;
          ey += (dy / d) * s;
          fear[i] = 1;
        }
      }
      fax[i] = ex;
      fay[i] = ey;
    }
    for (let i = 0; i < nf; i += 1) {
      let vx = fvx[i]! + fax[i]! * dt;
      let vy = fvy[i]! + fay[i]! * dt;
      vy *= 0.985; // fish prefer level swimming
      const fr = fear[i]!;
      const hi = maxV * (1 + fr * 1.3);
      const sp = Math.sqrt(vx * vx + vy * vy) + 1e-6;
      const lim = sp > hi ? hi / sp : sp < minV ? minV / sp : 1;
      vx *= lim;
      vy *= lim;
      fvx[i] = vx;
      fvy[i] = vy;
      fx[i] = clamp(fx[i]! + vx * dt, 1, cols - 2);
      fy[i] = clamp(fy[i]! + vy * dt, 5, this.hpx - 4);
      fear[i] = Math.max(0, fr - dt * 0.8);
    }
  }

  /** Verlet kelp: buoyancy up, current sideways, distance constraints. */
  private stepKelp(
    dt: number,
    p: Params,
    hasPtr: boolean,
    px: number,
    py: number,
  ) {
    const { kx, ky, kpx, kpy } = this;
    const dt2 = dt * dt;
    for (let k = 0; k < this.nk; k += 1) {
      const o = this.koff[k]!;
      const n = this.kn[k]!;
      for (let j = 1; j < n; j += 1) {
        const i = o + j;
        const x = kx[i]!;
        const y = ky[i]!;
        // floats near the tips (gas bladders) pull hardest
        let fxa = this.currentAt(x + k * 9, y, p) * (0.5 + 0.5 * (j / n));
        let fya = -16 - 24 * (j / n);
        if (hasPtr) {
          const dx = x - px;
          const dy = y - py;
          const d = Math.sqrt(dx * dx + dy * dy) + 0.5;
          if (d < 10) {
            const s = ((10 - d) / 10) * 420;
            fxa += (dx / d) * s;
            fya += (dy / d) * s * 0.4;
          }
        }
        const vx = (x - kpx[i]!) * 0.965;
        const vy = (y - kpy[i]!) * 0.965;
        kpx[i] = x;
        kpy[i] = y;
        kx[i] = x + vx + fxa * dt2;
        ky[i] = y + vy + fya * dt2;
      }
      // relax segment lengths; anchor stays put
      for (let it = 0; it < 6; it += 1) {
        for (let j = 1; j < n; j += 1) {
          const a = o + j - 1;
          const b = o + j;
          const dx = kx[b]! - kx[a]!;
          const dy = ky[b]! - ky[a]!;
          const d = Math.sqrt(dx * dx + dy * dy) + 1e-6;
          const diff = (d - KELP_SEG) / d;
          if (j === 1) {
            kx[b] = kx[b]! - dx * diff;
            ky[b] = ky[b]! - dy * diff;
          } else {
            kx[a] = kx[a]! + dx * diff * 0.5;
            ky[a] = ky[a]! + dy * diff * 0.5;
            kx[b] = kx[b]! - dx * diff * 0.5;
            ky[b] = ky[b]! - dy * diff * 0.5;
          }
        }
      }
      // keep tips below the surface and inside the stage
      for (let j = 1; j < n; j += 1) {
        const i = o + j;
        if (ky[i]! < 5) ky[i] = 5;
        kx[i] = clamp(kx[i]!, 0.2, this.cols - 0.2);
      }
    }
  }

  /** Jellyfish: pulse cycle (contract → thrust → glide/sink), Verlet tentacles. */
  private stepJelly(
    dt: number,
    p: Params,
    hasPtr: boolean,
    px: number,
    py: number,
  ) {
    const period = 2.6;
    this.jphase += dt / period;
    if (this.jphase >= 1) this.jphase -= 1;
    const ph = this.jphase;
    const cut = 0.22;
    // contraction squeezes the bell and drives water down → thrust up
    const squeeze = ph < cut ? Math.sin((Math.PI * ph) / cut) : 0;
    this.jscale = 1 - 0.4 * squeeze;
    // it pulses harder when below its (slowly wandering) cruising depth
    const target = this.hpx * (0.36 + 0.14 * Math.sin(this.t * 0.07));
    const drive = clamp(0.55 + (this.jy - target) / 18, 0.1, 1.4);
    let ay = 4; // slightly negatively buoyant: sinks while gliding
    if (ph < cut) ay -= 44 * squeeze * drive;
    let ax = this.currentAt(this.jx, this.jy, p) * 0.06;
    ax +=
      (this.cols * (0.5 + 0.3 * Math.sin(this.t * 0.035 + 1)) - this.jx) * 0.02;
    if (hasPtr) {
      const dx = this.jx - px;
      const dy = this.jy - py;
      const d = Math.sqrt(dx * dx + dy * dy) + 0.5;
      if (d < 14) {
        ax += (dx / d) * (14 - d) * 1.5;
        ay += (dy / d) * (14 - d) * 0.8;
      }
    }
    this.jvx = (this.jvx + ax * dt) * Math.exp(-0.8 * dt);
    this.jvy = (this.jvy + ay * dt) * Math.exp(-1.4 * dt);
    this.jx = clamp(this.jx + this.jvx * dt, 5, this.cols - 5);
    this.jy = clamp(this.jy + this.jvy * dt, 8, this.hpx - 14);
    // tentacles: heavy drag, slight sink, anchored under the bell rim
    const { tx, ty, tpx, tpy } = this;
    const dt2 = dt * dt;
    const L = 1.7;
    for (let a = 0; a < TENT; a += 1) {
      const o = a * TENT_N;
      tx[o] = this.jx + 0.5 + (a - (TENT - 1) / 2) * 2.6 * this.jscale;
      ty[o] = this.jy + 5;
      for (let j = 1; j < TENT_N; j += 1) {
        const i = o + j;
        const x = tx[i]!;
        const y = ty[i]!;
        const vx = (x - tpx[i]!) * 0.9;
        const vy = (y - tpy[i]!) * 0.9;
        tpx[i] = x;
        tpy[i] = y;
        const fxa =
          this.currentAt(x, y, p) * 0.4 +
          Math.sin(this.t * 1.9 + a * 1.9 - j * 0.7) * 14;
        tx[i] = x + vx + fxa * dt2;
        ty[i] = y + vy + 22 * dt2;
      }
      for (let it = 0; it < 4; it += 1) {
        for (let j = 1; j < TENT_N; j += 1) {
          const a0 = o + j - 1;
          const b = o + j;
          const dx = tx[b]! - tx[a0]!;
          const dy = ty[b]! - ty[a0]!;
          const d = Math.sqrt(dx * dx + dy * dy) + 1e-6;
          const diff = (d - L) / d;
          if (j === 1) {
            tx[b] = tx[b]! - dx * diff;
            ty[b] = ty[b]! - dy * diff;
          } else {
            tx[a0] = tx[a0]! + dx * diff * 0.5;
            ty[a0] = ty[a0]! + dy * diff * 0.5;
            tx[b] = tx[b]! - dx * diff * 0.5;
            ty[b] = ty[b]! - dy * diff * 0.5;
          }
        }
      }
    }
  }

  /** Bubbles: buoyancy vs quadratic drag, sinusoidal wobble, grow as they rise. */
  private stepBubbles(dt: number, p: Params) {
    const surf = 3;
    for (let i = 0; i < MAX_BUBBLES; i += 1) {
      if (this.bpop[i]! > 0) {
        this.bpop[i] = this.bpop[i]! - 1;
        continue;
      }
      if (!this.balive[i]) continue;
      const sz = this.bsz[i]!;
      let vy = this.bvy[i]!;
      const buoy = 30 + 40 * sz;
      vy += (-buoy - 0.08 * vy * Math.abs(vy) * 1.6) * dt;
      this.bvy[i] = vy;
      const y = this.by[i]! + vy * dt;
      this.by[i] = y;
      this.bph[i] = this.bph[i]! + dt * (5 + 3 * sz);
      this.bx0[i] =
        this.bx0[i]! + this.currentAt(this.bx0[i]!, y, p) * 0.04 * dt;
      this.bx[i] = this.bx0[i]! + Math.sin(this.bph[i]!) * (0.35 + 0.5 * sz);
      // grows as pressure drops
      this.bsz[i] = Math.min(1, sz + dt * 0.012 * Math.abs(vy) * 0.5);
      if (y <= surf) {
        this.balive[i] = 0;
        this.bpop[i] = 5;
        this.by[i] = surf;
        const x = Math.round(clamp(this.bx[i]!, 0, this.cols - 1));
        this.sv[x] = this.sv[x]! - 0.25 - 0.4 * sz;
      }
    }
  }

  // ------------------------------------------------------------- drawing
  private put(x: number, row: number, ch: number, col: number) {
    if (x < 0 || x >= this.cols || row < 0 || row >= this.rows) return;
    const i = row * this.cols + x;
    this.code[i] = ch;
    this.fg[i] = col;
  }

  draw(grid: AsciiGrid, p: Params) {
    const { cols, rows, t, code, fg, bg, lightMap } = this;
    const L = p.light;
    // god rays slant down-right and slowly sway
    const slant = 0.34 + 0.07 * Math.sin(t * 0.13);
    const floorRef = this.midDepth() / 0.42; // rough sand depth in px
    const dith = 0.5 / WATER.length;
    for (let y = 0; y < rows; y += 1) {
      const ypx = y * 2 + 1;
      const depth = clamp((ypx - 3) / (floorRef - 3));
      const base = 0.95 - depth * 0.86;
      const rayFade = (1 - depth * 0.7) * L;
      for (let x = 0; x < cols; x += 1) {
        const i = y * cols + x;
        const k = this.kind[i]!;
        if (k !== 0 && k !== 3 && y >= this.solid[x]!) continue;
        const u = x - ypx * slant;
        const s1 = Math.sin(u * 0.085 + Math.sin(t * 0.21) * 0.8);
        const s2 = Math.sin(u * 0.19 + 1.7 - t * 0.17);
        const s3 = Math.sin(u * 0.043 - t * 0.05 + 4);
        let ray = (s1 > 0 ? s1 ** 6 : 0) * 0.8 + (s2 > 0 ? s2 ** 10 : 0) * 0.6;
        ray *= 0.55 + 0.45 * s3;
        ray *= rayFade;
        // slow clouds of murk drifting through the water column
        const murk = noise2(x * 0.045 + t * 0.04, y * 0.16, 31) - 0.5;
        const lv = clamp(base + ray * 0.36 + murk * 0.08);
        const th = bayer8(x, y);
        // the distant reef: a dim, fogged ridge behind everything
        const far = this.farTop[x]!;
        if (y >= far && k === 0) {
          const into = y - far;
          const fog = clamp(0.55 + depth * 0.2 - into * 0.05);
          const rv = clamp(lv - 0.1 * (1 - fog) - 0.04 - into * 0.012);
          lightMap[i] = rv;
          if (into < 1) {
            // crisp ridge line: lower half silhouette over open water
            code[i] = CH.lower;
            fg[i] = pick(WATER, rv);
            bg[i] = pick(WATER, lv + (th - 0.5) * dith);
          } else {
            const tex = hash2(x, y, 57) * 0.5 + noise2(x * 0.3, y * 0.6, 58);
            code[i] =
              tex > 1.05
                ? CH.medium
                : tex > 0.7
                  ? CH.light
                  : tex > 0.5
                    ? 58
                    : SP;
            fg[i] = pick(WATER, rv + 0.1);
            bg[i] = pick(WATER, rv + (th - 0.5) * dith);
          }
          continue;
        }
        lightMap[i] = lv;
        bg[i] = pick(WATER, lv + (th - 0.5) * dith);
        // ray dust: ordered-dither specks inside the beams
        const rv = ray * 0.9;
        if (rv > 0.12 + th * 0.9) {
          code[i] =
            rv > 0.55 + th * 0.4
              ? 58 /* : */
              : th < 0.5
                ? 46 /* . */
                : 39; /* ' */
          fg[i] = pick(DUST, 0.15 + rv * 0.8 + (1 - depth) * 0.2);
        } else {
          // fine particulate: a faint grain so no stretch of water is flat
          const grain = noise2(x * 0.23 - t * 0.12, y * 0.55 + t * 0.05, 7);
          if (grain > 0.6 + th * 0.25) {
            code[i] = grain > 0.8 ? 0xb7 : 46;
            fg[i] = pick(WATER, lv + 0.16);
          } else {
            code[i] = SP;
            fg[i] = DUST[0]!;
          }
        }
      }
    }
    // marine snow
    for (let s = 0; s < this.ns; s += 1) {
      const x = Math.floor(this.sx[s]!);
      const row = Math.floor(this.sy[s]! / 2);
      if (row < 2 || row >= rows || x < 0 || x >= cols) continue;
      const i = row * cols + x;
      if (row >= this.solid[x]!) continue;
      code[i] = s % 3 === 0 ? 0xb7 : 46;
      fg[i] = pick(DUST, 0.2 + lightMap[i]! * 0.35);
    }

    // sand, rock and coral with caustics
    for (let x = 0; x < cols; x += 1) {
      const top = this.solid[x]!;
      const ft = this.floorTop[x]!;
      for (let y = Math.max(0, top - 6); y < rows; y += 1) {
        const i = y * cols + x;
        const k = this.kind[i]!;
        if (k === 0) continue;
        // caustic network: interference of moving waves, sharpened
        const qx = x * 0.42;
        const qy = y * 0.9;
        const a = Math.sin(qx + t * 0.9 + Math.sin(qy * 0.8 + t * 0.6) * 1.2);
        const b = Math.sin(
          qy * 1.1 - t * 0.75 + Math.sin(qx * 0.7 - t * 0.45) * 1.4,
        );
        const c = Math.sin((qx + qy) * 0.6 + t * 0.5);
        let ca = 1 - Math.abs(a + b + c) / 1.3;
        ca = ca > 0 ? ca * ca * ca : 0;
        const below = y - ft;
        const cl = ca * L * clamp(1 - below * 0.35) * 0.9;
        if (k === 1) {
          bg[i] = SAND_BG[Math.min(2, Math.max(0, Math.floor(below)))]!;
          const h = hash2(x, y, 41);
          if (cl > 0.35) {
            code[i] = cl > 0.65 ? 0x2248 /* ≈ */ : 126; /* ~ */
            fg[i] = pick(SAND, 0.55 + cl * 0.5);
          } else {
            code[i] =
              h < 0.3 ? 46 : h < 0.5 ? 44 : h < 0.62 ? 96 : h < 0.8 ? 58 : 32;
            fg[i] = pick(SAND, 0.15 + cl + (1 - clamp(below * 0.4)) * 0.25);
          }
          if (y === top && this.kind[i] === 1) {
            // dune crest line
            code[i] = ft - top > 0.15 ? 95 /* _ */ : 0x2594; /* ▔ */
            if (code[i] === 0x2594) code[i] = 126;
          }
        } else if (k === 2) {
          code[i] = this.stCode[i]!;
          // the rounded top: lower-half block over the water above it
          bg[i] =
            code[i] === CH.lower && y > 0 && this.kind[i - cols] !== 2
              ? bg[i - cols]!
              : this.stBg[i]!;
          const lit = y === top || y === top + 1 ? cl * 0.5 : 0;
          fg[i] = lit > 0.25 ? ROCK[3]! : this.stFg[i]!;
        } else {
          code[i] = this.stCode[i]!;
          fg[i] = this.stFg[i]!;
        }
      }
    }
    // anemones sway with the local current
    for (const an of this.anemones) {
      const cur =
        this.currentAt(an.x, an.row * 2, p) / Math.max(0.3, p.current * 40);
      for (let dx = -an.w; dx <= an.w; dx += 1) {
        const sw = cur + Math.sin(t * 1.3 + dx * 0.9) * 0.4;
        const ch =
          sw > 0.35 ? 41 : sw < -0.35 ? 40 : dx < 0 ? 92 : dx > 0 ? 47 : 124;
        this.put(an.x + dx, an.row, ch, an.col[1]!);
        if (Math.abs(dx) < an.w)
          this.put(
            an.x + dx + (sw > 0 ? 1 : sw < -0.3 ? -1 : 0),
            an.row - 1,
            0x2e,
            an.col[2]!,
          );
      }
    }

    this.drawKelp(1);
    this.drawFish();
    this.drawJelly();
    this.drawKelp(0);
    this.drawBubbles();
    this.drawSurface(L);

    for (let i = 0; i < cols * rows; i += 1) {
      grid.setCode(i, code[i]!, fg[i]!, bg[i]!);
    }
    // corner readout: the jellyfish's depth and the size of the school
    const depthM = Math.round(4 + (this.jy / this.hpx) * 16);
    const text =
      cols >= 48 ? `depth ${depthM}m  fish ${this.nf}` : `${depthM}m`;
    hud(grid, hudRow(rows), text, HUD);
  }

  /** Like put, but also paints the cell background. */
  private putB(x: number, row: number, ch: number, col: number, b: number) {
    if (x < 0 || x >= this.cols || row < 0 || row >= this.rows) return;
    const i = row * this.cols + x;
    this.code[i] = ch;
    this.fg[i] = col;
    this.bg[i] = b;
  }

  private drawKelp(back: number) {
    const { kx, ky, cols, rows } = this;
    for (let k = 0; k < this.nk; k += 1) {
      if (this.kback[k] !== back) continue;
      const o = this.koff[k]!;
      const n = this.kn[k]!;
      for (let j = 1; j < n; j += 1) {
        const a = o + j - 1;
        const b = o + j;
        const x = Math.floor((kx[a]! + kx[b]!) * 0.5);
        const row = Math.floor((ky[a]! + ky[b]!) * 0.25);
        if (x < 0 || x >= cols || row < 2 || row >= rows) continue;
        // lean of the segment (dx per px of rise) picks the stroke
        const s = (kx[b]! - kx[a]!) / Math.max(0.3, ky[a]! - ky[b]!);
        const ch =
          s > 1.1
            ? 47
            : s > 0.5
              ? 41
              : s > 0.18
                ? 125
                : s < -1.1
                  ? 92
                  : s < -0.5
                    ? 40
                    : s < -0.18
                      ? 123
                      : 124;
        const lit = this.lightMap[row * cols + x]! + (j / n) * 0.15;
        const side = (j >> 1) % 2 === 0 ? 1 : -1;
        const down = s > 0.12 ? 1 : s < -0.12 ? -1 : side;
        if (back) {
          // far stalks: dim, fogged silhouettes
          this.put(x, row, ch, pick(KELP, 0.08 + lit * 0.32));
          if (j > 2 && j % 3 === 0 && j < n - 1) {
            this.put(x + down, row, 126, pick(KELP, lit * 0.3));
          }
          continue;
        }
        // near stalks: a dark ribbon with a sunlit edge
        const rib = pick(KELP, 0.05 + lit * 0.2);
        this.putB(x, row, ch, pick(KELP, 0.35 + lit * 0.7), rib);
        if (j > 1 && j < n - 1 && j % 2 === 0) {
          // blades stream downstream; every other one reaches upstream
          const bx = side === down ? side : j % 4 === 0 ? side : 0;
          if (bx !== 0) {
            const bc = pick(KELP, 0.3 + lit * 0.65);
            this.putB(x + bx, row, bx > 0 ? 0x2019 : 0x2018, bc, rib);
            if (side === down) {
              this.put(x + bx * 2, row, 126, pick(KELP, 0.2 + lit * 0.6));
            }
          }
        }
        if (j === n - 1) {
          // a gas bladder at the tip
          this.put(x, row - 1, 111, pick(KELP, 0.55 + lit * 0.5));
        }
      }
    }
  }

  private drawFish() {
    const { nf, fx, fy, fvx, fsp, cols } = this;
    for (let i = 0; i < nf; i += 1) {
      const hx = Math.floor(fx[i]!);
      const row = Math.floor(fy[i]! / 2);
      if (row < 2 || row >= this.rows) continue;
      const sp = fsp[i]!;
      const right = fvx[i]! >= 0;
      const li = row * cols + Math.max(0, Math.min(cols - 1, hx));
      const ramp = FISH[sp as 0 | 1 | 2];
      const col = pick(ramp, clamp(0.4 + this.lightMap[li]! * 0.9));
      if (sp === 0) {
        for (let c = 0; c < 3; c += 1) {
          const x = right ? hx - 2 + c : hx + c;
          this.put(x, row, (right ? FISH_R : FISH_L)[c]!, col);
        }
      } else if (sp === 1) {
        // yellow tang: (°>  /  <°)
        const g = right ? TANG_R : TANG_L;
        for (let c = 0; c < 3; c += 1) {
          this.put(right ? hx - 2 + c : hx + c, row, g[c]!, col);
        }
      } else {
        this.put(right ? hx - 1 : hx + 1, row, right ? 0x203a : 0x2039, col); // › / ‹
        this.put(hx, row, right ? 62 : 60, col);
      }
    }
  }

  private drawJelly() {
    const { cols } = this;
    const row = Math.floor(this.jy / 2);
    const cx = Math.floor(this.jx);
    const sc = this.jscale;
    const glowRow = (r: number) => r >= 2 && r < this.rows;
    // soft glow around the bell
    for (let dy = -3; dy <= 6; dy += 1) {
      for (let dx = -12; dx <= 12; dx += 1) {
        const r = row + dy;
        const x = cx + dx;
        if (!glowRow(r) || x < 0 || x >= cols) continue;
        const d = (dx * dx) / 144 + ((dy - 1) * (dy - 1)) / 20;
        if (d > 1) continue;
        const i = r * cols + x;
        if (this.kind[i] === 1 || this.kind[i] === 2) continue;
        const lv = clamp(this.lightMap[i]! + 0.2 * (1 - d) * (1 - d));
        this.bg[i] = pick(WATER, lv);
      }
    }
    // tentacles: long, thinning and fading toward the tips
    for (let a = 0; a < TENT; a += 1) {
      const oral = a === TENT >> 1; // the frilly central arm
      for (let j = 1; j < TENT_N; j += 1) {
        const i0 = a * TENT_N + j - 1;
        const i1 = i0 + 1;
        const x = Math.floor(this.tx[i1]!);
        const r = Math.floor(this.ty[i1]! / 2);
        const s =
          (this.tx[i1]! - this.tx[i0]!) /
          Math.max(0.3, this.ty[i1]! - this.ty[i0]!);
        const ch = oral
          ? j % 2 === 0
            ? 0xa7 /* § */
            : 0x283 /* ʃ */
          : j >= TENT_N - 2
            ? j === TENT_N - 1
              ? 46
              : 0xb7
            : s > 0.5
              ? 92
              : s < -0.5
                ? 47
                : s > 0.18
                  ? 40
                  : s < -0.18
                    ? 41
                    : 124;
        const shade = oral ? 3 : Math.max(0, 3 - Math.floor((j * 4) / TENT_N));
        this.put(x, r, ch, JELLY[shade]!);
      }
    }
    // bell: a half-ellipse rasterised in half-rows, wide and flat when
    // relaxed, narrow and tall when contracted; scalloped rim below
    const rx = 9 * (0.6 + 0.4 * sc);
    const ry = 7 * (1.4 - 0.4 * sc);
    const bx0 = this.jx + 0.5;
    const by0 = this.jy + 4.5; // rim line, px
    const inBell = (x: number, py: number) => {
      const u = (x + 0.5 - bx0) / rx;
      const v = (py + 0.5 - by0) / ry;
      return py < by0 && u * u + v * v < 1;
    };
    const spin = Math.floor(this.t * 5);
    const r0 = Math.floor((by0 - ry) / 2) - 1;
    const r1 = Math.floor(by0 / 2);
    for (let r = r0; r <= r1; r += 1) {
      if (!glowRow(r)) continue;
      for (let x = Math.floor(bx0 - rx) - 1; x <= Math.ceil(bx0 + rx); x += 1) {
        if (x < 0 || x >= cols) continue;
        const top = inBell(x, r * 2);
        const bot = inBell(x, r * 2 + 1);
        if (!top && !bot) continue;
        const i = r * cols + x;
        const ux = (x + 0.5 - bx0) / rx;
        const vy = (r * 2 + 1 - by0) / ry; // -1 crown → 0 rim
        const rd = Math.sqrt(ux * ux + vy * vy);
        if (top && bot) {
          // translucent dome: the membrane is seen edge-on near the outline
          // (bright), face-on in the middle (the water shows through); a
          // highlight sits on the crown and a ring of gonads glows inside
          const hl = clamp(1 - Math.hypot(ux + 0.25, vy + 0.7) * 2.2);
          const mem = clamp((rd - 0.45) / 0.55) ** 2;
          const bright = clamp(mem * 0.85 + hl * 0.9);
          const ring = Math.abs(rd - 0.55) < 0.1 && vy > -0.6;
          const lit = ring && (x + spin) % 3 === 0;
          let ch: number;
          let col: number;
          if (ring) {
            ch = lit ? 0x2218 : 0xb7;
            col = JELLY[lit ? 4 : 3]!;
          } else {
            const th = bayer8(x, r);
            ch =
              bright > 0.75
                ? CH.medium
                : bright > 0.45
                  ? CH.light
                  : bright > 0.2 + th * 0.2
                    ? 0x2219
                    : bright > 0.08 + th * 0.2
                      ? 0xb7
                      : 32;
            col = pick(JELLY, 0.25 + bright * 0.75);
          }
          // the rim of the membrane tints the water; the middle stays clear
          const keep = this.bg[i]!;
          this.putB(x, r, ch, col, rd > 0.8 ? JELLY[0]! : keep);
        } else {
          // half-cell outline of the dome over the water
          this.code[i] = top ? CH.upper : CH.lower;
          this.fg[i] = JELLY[vy < -0.6 ? 4 : vy < -0.25 ? 3 : 1]!;
        }
      }
    }
    const rr = r1 + 1;
    if (glowRow(rr)) {
      const w = Math.round(rx);
      for (let dx = -w; dx <= w; dx += 1) {
        const ch = (dx + w) % 2 === 0 ? 0x2c7 : 39; // ˇ'
        this.put(Math.floor(bx0) + dx, rr, ch, JELLY[2 + ((dx + spin) & 1)]!);
      }
    }
  }

  private drawBubbles() {
    const { cols } = this;
    for (let i = 0; i < MAX_BUBBLES; i += 1) {
      const pop = this.bpop[i]!;
      if (!this.balive[i] && pop <= 0) continue;
      const x = Math.floor(this.bx[i]!);
      const row = Math.floor(this.by[i]! / 2);
      if (x < 0 || x >= cols || row < 0 || row >= this.rows) continue;
      if (pop > 0) {
        this.put(x, Math.max(1, row), pop > 2 ? 42 : 0xb0, BUBBLE[2]!);
        continue;
      }
      const sz = this.bsz[i]!;
      const ch = sz < 0.22 ? 46 : sz < 0.45 ? 0xb0 : sz < 0.75 ? 111 : 79; // . ° o O
      this.put(x, row, ch, BUBBLE[sz < 0.3 ? 1 : 2]!);
    }
  }

  /** Rows 0–1: the rippling surface seen from below, a bright Snell band. */
  private drawSurface(L: number) {
    const { cols, sh, t } = this;
    for (let x = 0; x < cols; x += 1) {
      const h = sh[x]!;
      const slope = sh[x < cols - 1 ? x + 1 : x]! - sh[x > 0 ? x - 1 : x]!;
      const glint = noise2(x * 0.3, t * 1.4, 9);
      const lv = clamp(0.35 + h * 0.6 + (glint - 0.5) * 0.6 + (L - 1) * 0.15);
      // row 0: the sky window, row 1: the wavy underside
      this.bg[x] = pick(SURF, lv * 0.75);
      this.code[x] =
        glint > 0.64
          ? 0x2248
          : h > 0.15
            ? 126
            : h < -0.15
              ? 45
              : slope > 0.05
                ? 0x2dc
                : 126;
      this.fg[x] = pick(SURF, lv + 0.35);
      const i = cols + x;
      const under = clamp(0.2 + h * 0.8 + (glint - 0.5) * 0.3);
      this.bg[i] = pick(WATER, 0.88 + under * 0.12);
      this.code[i] =
        h > 0.12 ? 0x2594 : h < -0.12 ? 95 : slope > 0 ? 0x2019 : 126;
      if (h > 0.12) this.code[i] = 126;
      this.fg[i] = pick(SURF, under);
    }
  }
}

function makeScene(params: SceneParams): AsciiScene {
  let sim: Reef | null = null;
  let acc = 0;
  const idle: PointerInput = { x: -99, y: -99, active: false };
  const ensure = (grid: AsciiGrid) => {
    if (!sim || sim.cols !== grid.cols || sim.rows !== grid.rows) {
      sim = new Reef(grid.cols, grid.rows, 0x5eed);
      acc = 0;
    }
    return sim;
  };
  return {
    init(grid) {
      sim = null;
      ensure(grid);
    },
    update(grid, _timeMs, dtMs, pointer) {
      const s = ensure(grid);
      const p = read(params);
      acc += Math.min(100, Math.max(0, dtMs)) / 1000;
      while (acc >= STEP) {
        s.step(STEP, p, pointer);
        acc -= STEP;
      }
      s.draw(grid, p);
    },
    staticFrame(grid) {
      const s = new Reef(grid.cols, grid.rows, 0x5eed);
      const p = read(params);
      for (let k = 0; k < 360; k += 1) s.step(STEP, p, idle);
      s.draw(grid, p);
    },
  };
}

const reef: SceneDef = {
  id: "reef",
  title: "Kelp reef",
  caption:
    "An underwater reef where a school of fish weaves between swaying kelp, a jellyfish pulses upward, bubbles rise and sunlight ripples across the sand.",
  physics: [
    "Fish: boids (separation, alignment, cohesion) with speed limits, soft walls and a mid-depth pull.",
    "Kelp: Verlet chains, 6 relaxation passes; buoyancy up, depth-varying noise current sideways.",
    "Jellyfish: bell contracts for thrust, then glides and sinks; tentacles are lagging Verlet strands.",
    "Bubbles: buoyancy vs quadratic drag, sinusoidal wobble, grow as they rise and pop into the surface.",
    "Surface: 1D wave equation; caustics are thresholded wave interference on the sand.",
  ],
  hint: "hover to scatter the fish, press for bubbles",
  colors: pal.colors,
  params: [
    { key: "current", label: "current", min: 0, max: 3, step: 0.05, value: 1 },
    {
      key: "cohesion",
      label: "cohesion",
      min: 0,
      max: 3,
      step: 0.05,
      value: 1,
    },
    {
      key: "speed",
      label: "fish speed",
      min: 0.2,
      max: 3,
      step: 0.05,
      value: 1,
    },
    { key: "light", label: "light", min: 0, max: 2, step: 0.05, value: 1 },
  ],
  fps: 30,
  create: makeScene,
};

export default reef;

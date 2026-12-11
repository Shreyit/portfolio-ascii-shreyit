// Waterfall pond: a night glade. A waterfall pours off a cliff into a pond
// whose surface is a 2D heightfield running the discrete wave equation;
// falling water is a pooled particle column that splashes impulses into the
// heightfield and throws ballistic spray and mist. A tiny knight wanders the
// near shore (gravity + ground follow) and wades in, pushing a wake; fireflies
// steer on smooth noise and light the grass and water around them.
import type { AsciiGrid } from "@/components/ascii/engine/grid";
import type { AsciiScene, PointerInput } from "@/components/ascii/engine/scene";
import {
  bayer8,
  CH,
  clamp,
  fbm,
  hash2,
  hud,
  hudRow,
  noise2,
  pick,
  rng,
  SceneColors,
} from "./kit";
import type { SceneDef, SceneParams } from "./types";

// ---- palette (≤ 80) -------------------------------------------------------
const pal = new SceneColors();
const SKY = pal.ramp(
  ["#03050c", "#060a17", "#0a1024", "#101a33", "#18254a", "#22325a"],
  6,
);
const CLOUD = pal.ramp(["#1e2a48", "#36476c"], 2);
const STAR = pal.ramp(["#4a5472", "#a8b2cf", "#fffbe8"], 3);
const MOON = pal.add("#f4f0da");
const MOON_DARK = pal.add("#cfc8a8");
const HALO = pal.ramp(["#16223f", "#1e2d50", "#2a3c64"], 3);
// Far ridge and the hazy back row of pines, then the near trees.
const HILL = pal.ramp(["#0c1426", "#111c31"], 2);
const TREE_FAR = pal.ramp(["#16243a", "#22344a"], 2);
const TREE = pal.ramp(["#0b1814", "#14291f", "#2a4a37"], 3);
const TREE_BG = pal.add("#060c0b");
const FOG = pal.ramp(["#131f36", "#1c2b47"], 2);
const GRASS = pal.ramp(
  ["#0e2217", "#18381f", "#28562f", "#3f7a46", "#79b46c"],
  5,
);
const SOIL_BG = pal.ramp(["#060b08", "#0a140d"], 2);
const FLOWER = pal.add("#b9a6e6");
const REED = pal.ramp(["#2a5030", "#5f8a4c"], 2);
const CATTAIL = pal.add("#6b4a2c");
const WATER = pal.ramp(
  [
    "#14304a",
    "#1b4462",
    "#245e7c",
    "#2e7a92",
    "#4496a8",
    "#6db6c0",
    "#a6d8dc",
    "#e6f6f4",
  ],
  8,
);
// Near the far shore the water mirrors the sky; it deepens toward us.
const WATER_BG = pal.ramp(
  ["#132a48", "#0f2240", "#0c1b34", "#09162a", "#071120"],
  5,
);
const REFL_BG = pal.ramp(["#1d3456", "#2c4a70", "#46668c"], 3);
const SHADOW_BG = pal.add("#050d18"); // trees and cliff mirrored in the pond
const ROCK = pal.ramp(
  ["#111620", "#1c2432", "#2b3546", "#435069", "#6c7d99"],
  5,
);
const CLIFF_BG = pal.ramp(["#080b11", "#0c1018", "#111722"], 3);
const MOSS = pal.ramp(["#25432b", "#3f6b3a"], 2);
const FALL_BG = pal.ramp(["#14344f", "#1d4766"], 2);
const FALL = pal.ramp(["#3f7ea6", "#7cb8d8", "#cdeaf6", "#f6fcff"], 4);
const FIREFLY = pal.ramp(["#6e5c28", "#c9a74a", "#ffeb7a"], 3);
const GLOW_BG = pal.add("#1f1c0e");
const KNIGHT = pal.add("#e8edf5");
const PLUME = pal.add("#e0525a");
const MIST = pal.ramp(["#4d667e", "#8aa4ba", "#c8d8e4"], 3);

// Cell materials.
const T_SKY = 0;
const T_TREE = 1;
const T_CLIFF = 2;
const T_POND = 3;
const T_LAND = 4;
const T_ROCK = 5;
const T_MOON = 6;
const T_STREAM = 7;
const T_HILL = 8;

const DT = 1 / 60; // fixed physics step
const GRAV = 50; // rows / s² for falling water and spray
const MAX_P = 640;
const N_FLY = 15;
// Wave stencil weights: rows are 2× as tall as columns and the pond is seen
// at a grazing angle, so vertical coupling is weaker → rings read as ellipses.
const WX = 1;
const WY = 0.3;

const code = (s: string) => s.charCodeAt(0);
const C_DOT = code(".");
const C_DASH = code("-");
const C_TILDE = code("~");
const C_APPROX = code("≈");
const C_CARET = code("^");
const C_STAR = code("*");
const C_BAR = code("|");
const C_SLASH = code("/");
const C_BSLASH = code("\\");
const C_COMMA = code(",");
const C_QUOTE = code("'");
const C_COLON = code(":");
const C_EQ = code("=");
const FALL_CH = "|¦:|!|'|";
const ROCK_CH = "   ..:;=";
const MIST_CH = ".·:░░";

export class Pond {
  W = 0;
  H = 0;
  t = 0;
  rand: () => number;
  // layout
  hz = 0;
  pT = 0;
  lipY = 0;
  wx0 = 0;
  wx1 = 0;
  mx = 0;
  my = 0;
  type = new Uint8Array(0);
  baseCh = new Uint16Array(0);
  baseFg = new Uint8Array(0);
  baseBg = new Uint8Array(0);
  star = new Float32Array(0);
  landDepth = new Uint8Array(0);
  bankTop = new Int16Array(0);
  wind = new Float32Array(0);
  // wave field
  h = new Float32Array(0);
  v = new Float32Array(0);
  cells = new Int32Array(0);
  nL = new Int32Array(0);
  nR = new Int32Array(0);
  nU = new Int32Array(0);
  nD = new Int32Array(0);
  // particles: kind 0 = falling water, 1 = spray
  px = new Float32Array(MAX_P);
  py = new Float32Array(MAX_P);
  pvx = new Float32Array(MAX_P);
  pvy = new Float32Array(MAX_P);
  plife = new Float32Array(MAX_P);
  pfloor = new Float32Array(MAX_P);
  pkind = new Uint8Array(MAX_P);
  pnext = 0;
  spawnAcc = 0;
  mist = new Float32Array(0);
  glow = new Float32Array(0);
  dens = new Uint8Array(0);
  // fireflies
  fx = new Float32Array(N_FLY);
  fy = new Float32Array(N_FLY);
  fh = new Float32Array(N_FLY);
  fph = new Float32Array(N_FLY);
  fw = new Float32Array(N_FLY);
  // knight
  kx = 0;
  ky = 0;
  kvy = 0;
  kdir = 1;
  kmode = 0; // 0 walk, 1 idle, 2 wade
  ktimer = 0;
  kstep = 0;
  kglint = 0;
  kMin = 0;
  kMax = 0;
  reeds = new Int16Array(0);
  ripples = 0;
  // pointer
  lastPx = -1;
  lastPy = -1;
  wasDown = false;
  // frame buffers
  oc = new Uint16Array(0);
  of = new Uint8Array(0);
  ob = new Uint8Array(0);

  constructor(seed: number) {
    this.rand = rng(seed);
  }

  init(W: number, H: number) {
    this.W = W;
    this.H = H;
    const N = W * H;
    const r = this.rand;
    this.type = new Uint8Array(N);
    this.baseCh = new Uint16Array(N).fill(32);
    this.baseFg = new Uint8Array(N);
    this.baseBg = new Uint8Array(N);
    this.star = new Float32Array(N);
    this.landDepth = new Uint8Array(N);
    this.bankTop = new Int16Array(W);
    this.wind = new Float32Array(W);
    this.h = new Float32Array(N);
    this.v = new Float32Array(N);
    this.mist = new Float32Array(N);
    this.glow = new Float32Array(N);
    this.dens = new Uint8Array(N);
    this.oc = new Uint16Array(N);
    this.of = new Uint8Array(N);
    this.ob = new Uint8Array(N);
    this.plife.fill(0);

    const hz = (this.hz = Math.round(H * 0.5));
    const pT = (this.pT = hz + 1);
    const pBot = Math.round(H * 0.83);
    const lipY = (this.lipY = Math.round(H * 0.28));
    const wfW = Math.max(3, Math.round(W * 0.055));
    const wx0 = (this.wx0 = Math.round(W * 0.19));
    const wx1 = (this.wx1 = wx0 + wfW - 1);
    this.mx = Math.round(W * 0.7);
    this.my = Math.max(4, Math.round(H * 0.3));
    const type = this.type;

    // Pond: a noisy superellipse, flat along the far shore, plus a plunge
    // pool under the falls.
    const cx = W * 0.56;
    const rx = W * 0.4;
    const cy = (pT + pBot) / 2;
    const ry = (pBot - pT) / 2 + 0.7;
    for (let y = pT; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        const d = dx * dx * dx * dx + dy * dy * dy * dy;
        const n = (noise2(x * 0.18, y * 0.6, 7) - 0.5) * 0.5;
        const pool = y <= pT + 2 && x >= wx0 - 3 && x <= wx1 + 3 && y < pBot;
        if (d + n < 1 || pool) type[y * W + x] = T_POND;
      }
    }
    // Rocks in the pond: reflective boundaries for the waves.
    const rocks: [number, number, number, number][] = [
      [wx1 + 6, pT + 1.6, Math.max(1.6, W * 0.016), 0.9],
      [W * 0.6, cy + 0.6, Math.max(2, W * 0.024), 1.1],
      [W * 0.84, pT + 1.2, Math.max(1.5, W * 0.015), 0.8],
      [W * 0.42, pBot - 1, Math.max(1.3, W * 0.012), 0.7],
    ];
    for (const [ox, oy, orx, ory] of rocks) {
      for (let y = Math.floor(oy - ory - 1); y <= oy + ory + 1; y += 1) {
        for (let x = Math.floor(ox - orx - 1); x <= ox + orx + 1; x += 1) {
          if (x < 0 || y < pT || x >= W || y >= H) continue;
          const i = y * W + x;
          if (type[i] !== T_POND) continue;
          const dx = (x + 0.5 - ox) / orx;
          const dy = (y + 0.5 - oy) / ory;
          if (dx * dx + dy * dy + (hash2(x, y, 5) - 0.5) * 0.5 < 1) {
            type[i] = T_ROCK;
          }
        }
      }
    }

    // Cliff: rises to the left of the falls, a ragged shoulder slopes down
    // to the far bank on the right; its base sits behind the pond.
    const top = new Float32Array(W);
    for (let x = 0; x < W; x += 1) {
      let t: number;
      if (x < wx0 - 2) {
        t = lipY - 1 - ((wx0 - 2 - x) / Math.max(1, wx0)) * H * 0.1;
      } else if (x <= wx1 + 1) {
        t = x < wx0 ? lipY - 1 : lipY;
      } else {
        t = lipY + (x - wx1 - 1) * 0.7;
      }
      top[x] = t + (noise2(x * 0.35, 1.5, 3) - 0.5) * 2;
    }
    // Below the horizon the cliff foot runs right up to the water's edge,
    // then gives way to the near bank's grass.
    let foot = wx0 - 2;
    for (let y = 0; y < H; y += 1) {
      let pl = -1;
      for (let x = 0; x < W * 0.4; x += 1) {
        const tt = type[y * W + x];
        if (tt === T_POND || tt === T_ROCK) {
          pl = x;
          break;
        }
      }
      if (y >= hz)
        foot = pl >= 0 && y < pT + 3 ? pl : Math.min(foot, pl < 0 ? W : pl) - 4;
      for (let x = 0; x < W; x += 1) {
        const i = y * W + x;
        if (type[i] !== T_SKY) continue;
        const base =
          y < hz ? W : foot + (pl >= 0 ? 0 : (noise2(y * 0.5, 9, 4) - 0.5) * 2);
        if (y >= top[x]! && x < base) type[i] = T_CLIFF;
        else if (y >= hz) type[i] = T_LAND;
      }
    }
    // The stream on the cliff top, running down into the lip.
    for (let x = Math.max(0, wx0 - Math.round(W * 0.09)); x <= wx1; x += 1) {
      const y = Math.ceil(top[x]!);
      if (y >= 0 && y < H && type[y * W + x] === T_CLIFF) {
        type[y * W + x] = T_STREAM;
      }
    }

    const baseCh = this.baseCh;
    const baseFg = this.baseFg;
    const baseBg = this.baseBg;

    // A far ridge behind the trees (lower where the moon sits), so the sky
    // steps back in layers instead of ending in one flat band.
    for (let x = 0; x < W; x += 1) {
      const nearMoon = Math.min(1, Math.abs(x - this.mx) / (W * 0.12));
      const ridge =
        hz -
        1 -
        H *
          (0.05 + 0.13 * fbm(x * 0.025, 3.1, 3, 17)) *
          (0.45 + 0.55 * nearMoon);
      for (let y = Math.max(0, Math.floor(ridge)); y < hz; y += 1) {
        const i = y * W + x;
        if (type[i] !== T_SKY) continue;
        type[i] = T_HILL;
        baseBg[i] = HILL[y - ridge < 1.5 ? 1 : 0]!;
      }
    }

    // Trees: a hazy back row along the far bank, a nearer row of taller
    // pines in clumps, and a few on the cliff top.
    const trees: [number, number, number, number][] = [];
    for (let x = wx1 + 3; x < W + 2;) {
      const tp = top[Math.min(W - 1, x)]!;
      const base = tp < hz ? Math.ceil(tp) - 1 : hz - 1;
      const ht = Math.round(H * (0.05 + 0.06 * noise2(x * 0.3, 5, 12)));
      if (base - ht > 1) trees.push([x, base, ht, 0]);
      x += 2 + Math.floor(r() * 2);
    }
    for (let x = wx1 + 2; x < W + 2;) {
      const nearMoon = Math.abs(x - this.mx) < W * 0.08 ? 0.45 : 1;
      const clump = noise2(x * 0.07, 2, 11);
      const ht = Math.round(H * (0.06 + 0.22 * clump) * nearMoon + r() * 2);
      const tp = top[Math.min(W - 1, x)]!;
      const base = tp < hz ? Math.ceil(tp) - 1 : hz - 1;
      if (clump > 0.3 && base - ht > 1)
        trees.push([x, base, Math.min(ht, base - 2), 1]);
      x += 2 + Math.floor(r() * 4);
    }
    for (let x = 1; x < wx0 - 6;) {
      const ht = Math.round(H * (0.08 + 0.08 * r()));
      const base = Math.ceil(top[x]!) - 1;
      if (base - ht > 1) trees.push([x, base, ht, 1]);
      x += 3 + Math.floor(r() * 5);
    }
    // Back row first, then short trees before tall ones so they overlap.
    trees.sort((a, b) => a[3] - b[3] || a[2] - b[2]);
    for (const [tx, tb, th, near] of trees) {
      for (let k = 0; k <= th; k += 1) {
        const y = tb - th + k;
        if (y < 0 || y >= H) continue;
        const hw = Math.floor(k * 0.5 + (k > 2 ? 0.5 : 0));
        for (let x = tx - hw; x <= tx + hw; x += 1) {
          if (x < 0 || x >= W) continue;
          const i = y * W + x;
          const tt = type[i]!;
          if (tt !== T_SKY && tt !== T_TREE && tt !== T_HILL) continue;
          type[i] = T_TREE;
          const edgeL = x === tx - hw;
          const edgeR = x === tx + hw;
          // Boughs: tiers of /\ with a lit shoulder on the moon side.
          const tier = (k + (tx & 1)) % 3 === 0;
          const ch =
            k === 0
              ? C_CARET
              : edgeL
                ? C_SLASH
                : edgeR
                  ? C_BSLASH
                  : tier && hw > 1
                    ? C_CARET
                    : hash2(x, y, 2) < (near ? 0.75 : 0.4)
                      ? code("A")
                      : 32;
          baseCh[i] = ch;
          if (near) {
            baseFg[i] =
              x >= tx + hw - 1 && hw > 0
                ? TREE[2]!
                : hash2(x, y, 3) < 0.5
                  ? TREE[1]!
                  : TREE[0]!;
            baseBg[i] = TREE_BG;
          } else {
            baseFg[i] = TREE_FAR[x >= tx + hw - 1 ? 1 : 0]!;
            baseBg[i] = HILL[0]!;
          }
        }
      }
    }

    // Sky: a dithered gradient brightening toward the horizon, a soft
    // dithered halo, and the moon (two square pixels per cell via ▀).
    const R = Math.max(2.6, W * 0.028);
    for (let y = 0; y < hz; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const i = y * W + x;
        if (type[i] !== T_SKY) continue;
        const dx = x + 0.5 - this.mx;
        const dyT = y * 2 + 0.5 - this.my * 2;
        const dyB = y * 2 + 1.5 - this.my * 2;
        const inT = dx * dx + dyT * dyT < R * R;
        const inB = dx * dx + dyB * dyB < R * R;
        const dith = bayer8(x, y) - 0.5;
        const skyBg =
          SKY[clamp(Math.floor((y / hz) * (SKY.length - 0.6) + dith), 0, 5)]!;
        const dc = Math.sqrt(dx * dx + ((dyT + dyB) / 2) ** 2);
        const hv = clamp(1 - (dc - R) / (R * 2.6));
        const hl = Math.floor(hv * hv * hv * 3.4 + dith * 0.8);
        const halo = hl > 0 ? HALO[Math.min(2, hl - 1)]! : skyBg;
        const crater = (px: number, py: number) =>
          noise2(px * 0.9, py * 0.9, 21) > 0.62 ? MOON_DARK : MOON;
        if (inT || inB) {
          type[i] = T_MOON;
          if (inT && inB) {
            baseCh[i] = CH.upper;
            baseFg[i] = crater(x, y * 2);
            baseBg[i] = crater(x, y * 2 + 1);
          } else {
            baseCh[i] = inT ? CH.upper : CH.lower;
            baseFg[i] = crater(x, y * 2 + (inT ? 0 : 1));
            baseBg[i] = halo;
          }
          continue;
        }
        baseBg[i] = halo;
        // Stars: sparse, fewer near the horizon and the moon.
        const s = hash2(x, y, 77);
        if (s < 0.04 * (1 - y / hz) && dc > R * 3.5) {
          this.star[i] = 0.2 + hash2(x, y, 78) * 6;
        }
      }
    }

    // Cliff and rock textures (static): stacked stone courses, dark and
    // coherent, wet and moonlit along the falls, fading into the night.
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const i = y * W + x;
        const tt = type[i]!;
        if (tt !== T_CLIFF && tt !== T_ROCK) continue;
        const above = y > 0 ? type[i - W]! : T_SKY;
        const right = x < W - 1 ? type[i + 1]! : T_SKY;
        const n = fbm(x * 0.16, y * 0.42, 3, 13);
        if (tt === T_CLIFF) {
          // Wet rock beside the falls catches the most light.
          const wet = Math.exp(-(((x - wx0) / Math.max(3, W * 0.04)) ** 2));
          const depthFade = y > hz ? (y - hz) / Math.max(1, H - hz) : 0;
          const shade =
            clamp(x / Math.max(1, wx1)) * 0.18 + wet * 0.25 - depthFade * 0.3;
          const bc = (y + (noise2(x * 0.09, 0.5, 22) - 0.5) * 4) / 2.6;
          const band = Math.floor(bc);
          const brow = bc - band < 0.38 ? 0 : 1;
          const bw = 6 + Math.floor(hash2(band, 1, 14) * 9);
          const off = Math.floor(hash2(band, 2, 15) * bw);
          const bx = Math.floor((x + off) / bw);
          const joint = (x + off) % bw === 0;
          const face = hash2(bx, band, 16);
          let b = 0.1 + face * 0.2 + n * 0.25 + shade;
          if (right !== T_CLIFF && right !== T_STREAM) b += 0.3;
          let ch: number;
          if (joint) {
            ch = hash2(x, y, 9) < 0.6 ? C_BAR : code("(");
            b *= 0.6;
          } else if (brow === 0 && face > 0.25) {
            ch = face > 0.7 ? code("_") : C_DASH;
            b += 0.15;
          } else {
            const g = clamp(b + (hash2(x, y, 12) - 0.5) * 0.2);
            ch = ROCK_CH.charCodeAt(Math.floor(g * (ROCK_CH.length - 0.01)));
          }
          if (above !== T_CLIFF && above !== T_STREAM) {
            ch = hash2(x, y, 4) < 0.5 ? C_COMMA : code('"');
            baseFg[i] = MOSS[hash2(x, y, 6) < 0.5 ? 0 : 1]!;
          } else baseFg[i] = pick(ROCK, clamp(b));
          baseCh[i] = ch;
          const bl = clamp(face * 0.5 + n * 0.6 + wet * 0.5 - depthFade * 0.8);
          baseBg[i] = CLIFF_BG[bl > 0.75 ? 2 : bl > 0.4 ? 1 : 0]!;
          continue;
        }
        // Pond boulders: a rounded moonlit cap (▄ over the water), then a
        // dark body with a lit right flank.
        const left = x > 0 ? type[i - 1]! : T_SKY;
        const lit = (right !== T_ROCK ? 0.3 : 0) - (left !== T_ROCK ? 0.15 : 0);
        if (above !== T_ROCK) {
          baseCh[i] = CH.lower;
          baseFg[i] = pick(ROCK, 0.55 + lit + n * 0.2);
          baseBg[i] = WATER_BG[0]!;
        } else {
          // Dark wet mass; only the moon-side flank picks up texture.
          baseCh[i] = lit > 0 ? CH.medium : hash2(x, y, 6) < 0.3 ? C_DOT : 32;
          baseFg[i] = lit > 0 ? ROCK[3]! : ROCK[2]!;
          baseBg[i] = ROCK[n > 0.5 ? 1 : 0]!;
        }
      }
    }

    // Pond base: the far shore mirrored in the water (trees and cliff as
    // dark shapes), the sky's glow below that, deepening toward us.
    for (let y = pT; y < H; y += 1) {
      const depth = (y - pT) / Math.max(1, pBot - pT);
      const src = hz - 1 - (y - pT);
      for (let x = 0; x < W; x += 1) {
        const i = y * W + x;
        if (type[i] !== T_POND) continue;
        const wob = Math.round((noise2(x * 0.5, y * 1.3, 8) - 0.5) * 2);
        const sx = clamp(x + wob, 0, W - 1);
        const st = src >= 0 ? type[src * W + sx]! : T_SKY;
        if (st === T_TREE || st === T_CLIFF || st === T_STREAM)
          baseBg[i] = SHADOW_BG;
        else if (st === T_HILL) baseBg[i] = WATER_BG[3]!;
        else
          baseBg[i] = pick(
            WATER_BG,
            clamp(depth + (bayer8(x, y) - 0.5) * 0.22),
          );
      }
    }

    // Land depth below the first land cell of each run (for grass blades).
    for (let x = 0; x < W; x += 1) {
      let d = 0;
      for (let y = 0; y < H; y += 1) {
        const i = y * W + x;
        if (type[i] === T_LAND) {
          this.landDepth[i] = Math.min(255, d);
          d += 1;
        } else d = 0;
      }
      // Near shore: first land row under the pond's lowest water cell.
      let bt = pBot + 1;
      for (let y = H - 1; y >= pT; y -= 1) {
        const t = type[y * W + x]!;
        if (t === T_POND || t === T_ROCK) {
          bt = y + 1;
          break;
        }
      }
      this.bankTop[x] = Math.min(H - 1, bt);
    }

    // Wave-field topology: neighbours outside the pond point back at the
    // cell itself (reflective Neumann boundary on shore and rocks).
    let n = 0;
    for (let i = 0; i < N; i += 1) if (type[i] === T_POND) n += 1;
    this.cells = new Int32Array(n);
    this.nL = new Int32Array(n);
    this.nR = new Int32Array(n);
    this.nU = new Int32Array(n);
    this.nD = new Int32Array(n);
    let k = 0;
    for (let i = 0; i < N; i += 1) {
      if (type[i] !== T_POND) continue;
      const x = i % W;
      const y = (i - x) / W;
      const ok = (j: number) => type[j] === T_POND;
      this.cells[k] = i;
      this.nL[k] = x > 0 && ok(i - 1) ? i - 1 : i;
      this.nR[k] = x < W - 1 && ok(i + 1) ? i + 1 : i;
      this.nU[k] = y > 0 && ok(i - W) ? i - W : i;
      this.nD[k] = y < H - 1 && ok(i + W) ? i + W : i;
      k += 1;
    }

    // Reeds at the pond's ends and along the near shore.
    const reedXs: number[] = [];
    for (let x = 1; x < W - 1; x += 1) {
      const bt = this.bankTop[x]!;
      const edge = type[(bt - 1) * W + x] === T_POND;
      const nearEnd = x < cx - rx * 0.7 || x > cx + rx * 0.7;
      const clump = noise2(x * 0.3, 4, 31);
      if (
        edge &&
        x > wx1 + 3 &&
        clump > (nearEnd ? 0.45 : 0.72) &&
        hash2(x, 3, 32) < 0.7
      )
        reedXs.push(x);
    }
    this.reeds = Int16Array.from(reedXs);

    // Fireflies scattered over the glade.
    for (let f = 0; f < N_FLY; f += 1) {
      this.fx[f] = wx1 + 4 + r() * (W - wx1 - 8);
      this.fy[f] = hz - H * 0.15 + r() * (H - hz + H * 0.1);
      this.fh[f] = r() * Math.PI * 2;
      this.fph[f] = r() * Math.PI * 2;
      this.fw[f] = 1.5 + r() * 2.5;
    }

    // Knight on the near shore.
    this.kMin = Math.max(wx1 + 8, Math.round(W * 0.3));
    this.kMax = W - 3;
    this.kx = Math.round(W * 0.66);
    this.ky = this.bankTop[Math.round(this.kx)]!;
    this.kvy = 0;
    this.kdir = -1;
    this.kmode = 0;
    this.ktimer = 3;
  }

  /** Feet row the knight stands on at column x. */
  ground(x: number, wading: boolean): number {
    const xi = Math.max(0, Math.min(this.W - 1, Math.round(x)));
    const bt = this.bankTop[xi]!;
    if (wading && this.type[(bt - 1) * this.W + xi] === T_POND) return bt - 1;
    return bt;
  }

  isPond(x: number, y: number): number {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    if (xi < 0 || yi < 0 || xi >= this.W || yi >= this.H) return -1;
    const i = yi * this.W + xi;
    return this.type[i] === T_POND ? i : -1;
  }

  /** Gaussian impulse into the heightfield (negative = push the water down). */
  poke(x: number, y: number, amp: number, rad: number) {
    const W = this.W;
    const ry = Math.max(1, rad * 0.45);
    for (let yy = Math.floor(y - ry - 1); yy <= y + ry + 1; yy += 1) {
      for (let xx = Math.floor(x - rad - 1); xx <= x + rad + 1; xx += 1) {
        if (xx < 0 || yy < 0 || xx >= W || yy >= this.H) continue;
        const i = yy * W + xx;
        if (this.type[i] !== T_POND) continue;
        const dx = (xx + 0.5 - x) / rad;
        const dy = (yy + 0.5 - y) / ry;
        this.h[i] = this.h[i]! + amp * Math.exp(-(dx * dx + dy * dy) * 1.5);
      }
    }
  }

  spawn(
    x: number,
    y: number,
    vx: number,
    vy: number,
    life: number,
    kind: number,
    floor: number,
  ) {
    for (let n = 0; n < MAX_P; n += 1) {
      const p = (this.pnext + n) % MAX_P;
      if (this.plife[p]! <= 0) {
        this.px[p] = x;
        this.py[p] = y;
        this.pvx[p] = vx;
        this.pvy[p] = vy;
        this.plife[p] = life;
        this.pkind[p] = kind;
        this.pfloor[p] = floor;
        this.pnext = (p + 1) % MAX_P;
        return;
      }
    }
  }

  splash(x: number, y: number, n: number, power: number) {
    const r = this.rand;
    for (let s = 0; s < n; s += 1) {
      this.spawn(
        x,
        y - 0.3,
        (r() - 0.5) * 10 * power,
        -(5 + r() * 9) * power,
        0.4 + r() * 0.6,
        1,
        y,
      );
    }
  }

  pointer(p: PointerInput) {
    const down = !!p.down;
    if (p.active) {
      const i = this.isPond(p.x, p.y);
      if (i >= 0) {
        const moved =
          this.lastPx < 0
            ? 0
            : Math.hypot(p.x - this.lastPx, (p.y - this.lastPy) * 2);
        // Gentle wake: a dimple that deepens with drag speed.
        this.poke(p.x, p.y, -Math.min(1.2, 0.06 + moved * 0.25), 1.6);
        if (down && !this.wasDown) {
          this.poke(p.x, p.y, -6, 2.6); // a dropped stone
          this.splash(p.x, p.y, 14, 1.2);
          this.addMist(p.x, p.y, 0.5);
        }
      }
      this.lastPx = p.x;
      this.lastPy = p.y;
    } else {
      this.lastPx = -1;
    }
    this.wasDown = down;
  }

  addMist(x: number, y: number, a: number) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    if (xi < 1 || yi < 1 || xi >= this.W - 1 || yi >= this.H - 1) return;
    const i = yi * this.W + xi;
    this.mist[i] = Math.min(1.5, this.mist[i]! + a);
  }

  step(prm: SceneParams) {
    const W = this.W;
    const H = this.H;
    const r = this.rand;
    const damp = clamp(prm.damping ?? 0.99, 0.9, 0.9995);
    const c2 = clamp(prm.speed ?? 0.5, 0.05, 1);
    const flow = clamp(prm.flow ?? 0.6, 0, 1);
    const windP = clamp(prm.wind ?? 0.35, 0, 1);
    this.t += DT;
    const t = this.t;
    const h = this.h;
    const v = this.v;
    const cells = this.cells;
    const n = cells.length;

    // ---- wave equation (symplectic Euler, velocity form) ----
    const wsum = 2 * WX + 2 * WY;
    for (let k = 0; k < n; k += 1) {
      const i = cells[k]!;
      const avg =
        (WX * (h[this.nL[k]!]! + h[this.nR[k]!]!) +
          WY * (h[this.nU[k]!]! + h[this.nD[k]!]!)) /
        wsum;
      v[i] = (v[i]! + (avg - h[i]!) * c2) * damp;
    }
    let mean = 0;
    for (let k = 0; k < n; k += 1) {
      const i = cells[k]!;
      const hv = h[i]! + v[i]!;
      h[i] = hv > 8 ? 8 : hv < -8 ? -8 : hv;
      mean += h[i]!;
    }
    // Remove the DC level the falls keep pumping in.
    mean = n > 0 ? mean / n : 0;
    for (let k = 0; k < n; k += 1) h[cells[k]!] = h[cells[k]!]! - mean;

    // Wind ripples: tiny random pats on the open water.
    if (n > 0) {
      const pats = Math.floor(windP * 8 + r());
      for (let s = 0; s < pats; s += 1) {
        const i = cells[Math.floor(r() * n)]!;
        h[i] = h[i]! + (r() - 0.5) * 0.9 * windP;
      }
    }

    // ---- waterfall particles ----
    this.spawnAcc += flow * 220 * DT;
    const span = this.wx1 - this.wx0 + 1;
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      this.spawn(
        this.wx0 + r() * span,
        this.lipY + r() * 0.5,
        (r() - 0.5) * 0.8,
        1 + r() * 2,
        3,
        0,
        this.pT + r() * 1.5,
      );
    }
    for (let p = 0; p < MAX_P; p += 1) {
      if (this.plife[p]! <= 0) continue;
      const kind = this.pkind[p]!;
      let vx = this.pvx[p]!;
      let vy = this.pvy[p]!;
      vy += GRAV * DT;
      if (kind === 0) {
        vx += (r() - 0.5) * 6 * DT; // turbulent jitter
        vx += ((this.wx0 + span / 2 - this.px[p]!) * 0.4 + windP * 0.6) * DT;
      } else {
        vx += windP * 4 * DT;
        vx *= 0.99;
      }
      const x = this.px[p]! + vx * DT;
      const y = this.py[p]! + vy * DT;
      this.pvx[p] = vx;
      this.pvy[p] = vy;
      this.px[p] = x;
      this.py[p] = y;
      this.plife[p] = this.plife[p]! - DT;
      if (x < 0 || x >= W || y >= H) {
        this.plife[p] = 0;
        continue;
      }
      if (y >= this.pfloor[p]! && vy > 0) {
        // Splash down: kick the heightfield and maybe throw spray.
        const i = this.isPond(x, y);
        if (kind === 0) {
          if (i >= 0) h[i] = h[i]! - (0.3 + r() * 0.35);
          if (r() < 0.35) this.splash(x, this.pfloor[p]!, 1, 0.9);
          this.addMist(x + (r() - 0.5) * 9, y + (r() - 0.65) * 4, 0.3);
        } else if (i >= 0) {
          h[i] = h[i]! - 0.08;
        }
        this.plife[p] = 0;
      }
    }

    // ---- mist: rises, spreads, drifts downwind, fades ----
    const mx0 = Math.max(1, this.wx0 - 14);
    const mx1 = Math.min(W - 2, this.wx1 + 18);
    const my0 = Math.max(1, this.lipY);
    const my1 = Math.min(H - 2, this.pT + 5);
    const m = this.mist;
    const drift = windP * 0.3;
    for (let y = my0; y <= my1; y += 1) {
      for (let x = mx0; x <= mx1; x += 1) {
        const i = y * W + x;
        const nb =
          0.42 * m[i]! +
          0.2 * (m[i - 1]! * (1 + drift) + m[i + 1]! * (1 - drift)) +
          0.18 * m[i + W]!;
        m[i] = nb * 0.985;
      }
    }

    // ---- wind field over x (gusts travel downwind) ----
    for (let x = 0; x < W; x += 1) {
      const g = noise2(x * 0.06 - t * (0.4 + windP * 1.6), t * 0.15, 41);
      this.wind[x] =
        windP * (0.15 + 1.5 * g) +
        Math.sin(t * 2.3 + x * 0.45) * (0.1 + 0.25 * windP);
    }

    // ---- fireflies: wander steering on smooth noise ----
    const fx0 = this.wx1 + 2;
    const fy0 = Math.max(1, this.hz - H * 0.22);
    for (let f = 0; f < N_FLY; f += 1) {
      let hd = this.fh[f]!;
      hd += (noise2(f * 7.3, t * 0.35, 51) - 0.5) * 5 * DT;
      let x = this.fx[f]!;
      let y = this.fy[f]!;
      // Soft walls: steer back toward the glade.
      const tx = x < fx0 ? 1 : x > W - 2 ? -1 : 0;
      const ty = y < fy0 ? 1 : y > H - 1.5 ? -1 : 0;
      if (tx || ty) {
        const want = Math.atan2(ty, tx);
        let d = want - hd;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        hd += d * 2 * DT;
      }
      const spd = 1.6 + windP * 0.6;
      x += (Math.cos(hd) * spd + windP * 0.5) * DT;
      y += Math.sin(hd) * spd * 0.5 * DT;
      this.fh[f] = hd;
      this.fx[f] = clamp(x, 0, W - 1);
      this.fy[f] = clamp(y, 0, H - 1);
    }

    this.stepKnight();
  }

  stepKnight() {
    const r = this.rand;
    this.ktimer -= DT;
    this.kglint = Math.max(0, this.kglint - DT);
    if (this.ktimer <= 0) {
      const roll = r();
      if (this.kmode === 1 || roll < 0.45) {
        this.kmode = r() < 0.3 ? 2 : 0;
        if (r() < 0.4) this.kdir = -this.kdir;
        this.ktimer = 2 + r() * 4;
      } else {
        this.kmode = 1;
        this.ktimer = 1 + r() * 2.5;
        if (r() < 0.5) this.kglint = 0.6;
        if (r() < 0.35 && this.kvy === 0) this.kvy = -11; // a little hop
      }
    }
    const wading = this.kmode === 2;
    if (this.kmode !== 1) {
      const spd = wading ? 2.2 : 3.2;
      this.kx += this.kdir * spd * DT;
      this.kstep += spd * DT;
      if (this.kx < this.kMin) {
        this.kx = this.kMin;
        this.kdir = 1;
      } else if (this.kx > this.kMax) {
        this.kx = this.kMax;
        this.kdir = -1;
      }
    }
    // Gravity and ground follow: fall onto lower ground, step up onto higher.
    const g = this.ground(this.kx, wading);
    this.kvy += GRAV * 0.9 * DT;
    this.ky += this.kvy * DT;
    if (this.ky >= g) {
      if (this.kvy > 6) {
        const i = this.isPond(this.kx, g);
        if (i >= 0) {
          this.poke(this.kx, g, -1.5, 1.5);
          this.splash(this.kx, g, 5, 0.6);
        }
      }
      this.ky = g;
      this.kvy = 0;
    } else if (this.ky > g - 0.01 && this.kvy === 0) {
      this.ky = g;
    }
    // Wading: the legs push a bow wave ahead and a trough behind.
    const fi = this.isPond(this.kx, this.ky);
    if (fi >= 0 && this.kmode !== 1) {
      this.poke(this.kx + this.kdir * 1.2, this.ky, 0.12, 1.2);
      this.poke(this.kx - this.kdir * 1.0, this.ky, -0.12, 1.2);
    }
  }

  // ---- drawing ----------------------------------------------------------
  draw(grid: AsciiGrid) {
    const W = this.W;
    const H = this.H;
    const t = this.t;
    const type = this.type;
    const h = this.h;
    const oc = this.oc;
    const of = this.of;
    const ob = this.ob;
    const glow = this.glow;

    // Firefly light: a soft elliptical splat per firefly.
    glow.fill(0);
    for (let f = 0; f < N_FLY; f += 1) {
      const b = this.flyBright(f);
      const cx = this.fx[f]!;
      const cy = this.fy[f]!;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -3; dx <= 3; dx += 1) {
          const x = Math.floor(cx) + dx;
          const y = Math.floor(cy) + dy;
          if (x < 0 || y < 0 || x >= W || y >= H) continue;
          const ex = (x + 0.5 - cx) / 3.2;
          const ey = (y + 0.5 - cy) / 1.4;
          const d = 1 - (ex * ex + ey * ey);
          if (d > 0) glow[y * W + x] = glow[y * W + x]! + b * d * 0.6;
        }
      }
    }

    const glintW = W * 0.04;
    const fallTick = Math.floor(t * 18);
    const pDepth = Math.max(1, Math.round(H * 0.83) - this.pT);
    const fog0 = this.hz - 3;
    let ripples = 0;
    for (let y = 0; y < H; y += 1) {
      const rowT = y / H;
      const pd = clamp((y - this.pT) / pDepth);
      for (let x = 0; x < W; x += 1) {
        const i = y * W + x;
        const tt = type[i]!;
        const gl = glow[i]!;
        let ch = this.baseCh[i]!;
        let fg = this.baseFg[i]!;
        let bg = this.baseBg[i]!;
        if (tt === T_SKY) {
          ch = 32;
          bg = bg || pick(SKY, y / Math.max(1, this.hz));
          const s = this.star[i]!;
          if (s > 0) {
            const tw = 0.5 + 0.5 * Math.sin(t * (1 + s * 0.6) + s * 13);
            ch = s > 4.5 && tw > 0.7 ? C_STAR : tw > 0.35 ? C_DOT : code("·");
            fg = STAR[s > 4.5 ? (tw > 0.5 ? 2 : 1) : tw > 0.6 ? 1 : 0]!;
          } else {
            // Moonlit cloud wisps drifting with the wind.
            const c = fbm(x * 0.045 - t * 0.25, y * 0.32, 3, 61);
            const band = c - 0.62 - rowT * 0.08;
            if (band > 0) {
              ch = band > 0.08 ? C_TILDE : C_DASH;
              fg = pick(CLOUD, band * 7);
            }
          }
          if (gl > 0.15 && ch === 32) {
            ch = C_DOT;
            fg = FIREFLY[0]!;
          }
        } else if (tt === T_HILL) {
          ch = 32;
          if (gl > 0.15) {
            ch = C_DOT;
            fg = FIREFLY[0]!;
          }
        } else if (tt === T_POND) {
          // Water: height + slope → fake normal · moon direction.
          const hv = h[i]!;
          const sx =
            (x < W - 1 && type[i + 1] === T_POND ? h[i + 1]! : hv) -
            (x > 0 && type[i - 1] === T_POND ? h[i - 1]! : hv);
          const sy =
            (type[i + W] === T_POND ? h[i + W]! : hv) -
            (y > 0 && type[i - W] === T_POND ? h[i - W]! : hv);
          const lit = -sx * 0.55 + sy * 0.9;
          // The moon's path widens toward us.
          const gw = glintW * (0.55 + pd * 0.9);
          const band = Math.exp(-(((x - this.mx) / gw) ** 2));
          const depth = pd;
          if (hv > 0.4 || hv < -0.4) ripples += 1;
          // Signed shade: crests and slopes facing the moon light up, troughs
          // and slopes facing away fall into the dark water body.
          const sh = hv * 1.6 + lit * 1.1;
          let vv = 0.3 - depth * 0.12 + sh * 0.3 + gl * 0.8;
          const shimmer = hash2(x, y * 7 + Math.floor(t * 3 + x * 0.13), 9);
          if (sh > 0.95) {
            ch = sh > 1.6 ? C_STAR : C_CARET; // crest catching moonlight
            vv += 0.35;
          } else if (sh > 0.5) {
            ch = C_APPROX;
            vv += 0.12;
          } else if (sh > 0.22) {
            ch = C_TILDE;
            vv += band * 0.25;
          } else if (sh > 0.07) {
            ch = band > 0.3 && shimmer < band ? C_EQ : C_DASH;
            vv += band * 0.3;
          } else if (sh < -0.3) {
            ch = sh < -0.7 ? C_DOT : 32; // trough
            vv -= 0.1;
          } else if (band > 0.25 && shimmer < band * 0.75) {
            // Calm: the moon's broken reflection path.
            ch = shimmer < band * 0.3 ? C_EQ : C_DASH;
            vv += 0.35 * band + 0.15;
          } else {
            // Slow swells: faint strokes so open water never goes flat.
            const sw = noise2(x * 0.11 - t * 0.25, y * 0.85 + t * 0.1, 23);
            ch =
              sw > 0.7
                ? C_TILDE
                : sw > 0.6
                  ? C_DASH
                  : shimmer < 0.06
                    ? C_DOT
                    : 32;
            vv -= sw > 0.6 ? 0.05 : 0;
          }
          // Foam where waves slap the rocks and shore.
          if (Math.abs(hv) > 0.45 && this.nearSolid(i)) {
            ch = C_STAR;
            vv += 0.25;
          }
          fg = pick(WATER, vv);
          // Broken moonlight on the water: brighter cells along the path.
          const streak = noise2(x * 0.45 - t * 0.4, y * 1.9 + t * 0.9, 19);
          const rs = band * (streak * 1.5 - 0.25 + sh * 0.35);
          if (rs > 0.45) bg = REFL_BG[rs > 0.95 ? 2 : rs > 0.7 ? 1 : 0]!;
        } else if (tt === T_LAND) {
          const d = this.landDepth[i]!;
          const near = y > this.pT;
          const hsh = hash2(x, y, 17);
          const lean =
            this.wind[x]! * (d === 0 ? 1 : d === 1 ? 0.55 : 0.3) +
            (hsh - 0.5) * 0.3;
          const blade = d < 2 || hsh < (near ? 0.55 : 0.3);
          if (blade) {
            ch =
              lean > 0.38
                ? C_SLASH
                : lean < -0.38
                  ? C_BSLASH
                  : d === 0
                    ? hsh < 0.5
                      ? C_BAR
                      : code("ı")
                    : hsh < 0.3
                      ? C_COMMA
                      : hsh < 0.5
                        ? C_QUOTE
                        : C_BAR;
            if (lean > 0.95 && d === 0) ch = C_COMMA; // flattened by a gust
          } else {
            ch = hsh < 0.75 ? C_DOT : hsh < 0.85 ? C_COLON : 32;
          }
          let vv =
            0.62 - d * 0.09 + (hsh - 0.5) * 0.25 - (near ? 0 : 0.35) + gl * 0.9;
          if (d === 0) vv += 0.08;
          if (!blade) vv -= 0.25;
          fg = pick(GRASS, vv);
          if (d >= 1 && hsh > 0.985 && near) {
            ch = C_STAR;
            fg = FLOWER;
          }
          bg = gl > 0.45 ? GLOW_BG : SOIL_BG[d > 1 ? 0 : 1]!;
        } else if (tt === T_STREAM) {
          const s = hash2(x - Math.floor(t * 8), y, 33);
          ch = s < 0.4 ? C_TILDE : s < 0.7 ? C_DASH : C_APPROX;
          fg = FALL[s < 0.15 ? 2 : s < 0.6 ? 1 : 0]!;
          bg = FALL_BG[0]!;
        } else if (tt === T_TREE || tt === T_CLIFF || tt === T_ROCK) {
          if (gl > 0.35 && tt !== T_CLIFF)
            fg = tt === T_TREE ? TREE[2]! : ROCK[4]!;
        }
        // Low fog drifting along the far bank.
        if (y >= fog0 && y < this.pT && tt !== T_CLIFF && tt !== T_MOON) {
          const f =
            fbm(x * 0.09 - t * 0.3, y * 0.9, 2, 27) + (y - fog0) * 0.06 - 0.6;
          if (f > 0.04 + (bayer8(x, y) - 0.5) * 0.1) {
            bg = FOG[f > 0.13 ? 1 : 0]!;
            if (ch === 32 && f > 0.25 && hash2(x, y, 28) < 0.3) {
              ch = C_TILDE;
              fg = CLOUD[1]!;
            }
          }
        }
        oc[i] = ch;
        of[i] = fg;
        ob[i] = bg;
      }
    }
    this.ripples = ripples;

    this.drawFalls(fallTick);
    this.drawReeds();
    this.drawParticles();
    this.drawMist();
    this.drawFireflies();
    this.drawKnight();

    for (let i = 0; i < W * H; i += 1) grid.setCode(i, oc[i]!, of[i]!, ob[i]!);
    let lit = 0;
    for (let f = 0; f < N_FLY; f += 1) if (this.flyBright(f) > 0.5) lit += 1;
    hud(grid, hudRow(H), `ripples ${this.ripples}  fireflies ${lit}`, ROCK[4]!);
  }

  nearSolid(i: number): boolean {
    const t = this.type;
    const W = this.W;
    return (
      t[i - 1] === T_ROCK ||
      t[i + 1] === T_ROCK ||
      t[i - W] === T_ROCK ||
      t[i + W] === T_ROCK ||
      t[i + W] === T_LAND
    );
  }

  flyBright(f: number): number {
    const s = 0.5 + 0.5 * Math.sin(this.t * this.fw[f]! + this.fph[f]!);
    return 0.12 + 0.88 * s * s;
  }

  drawFalls(tick: number) {
    const W = this.W;
    const { wx0, wx1, lipY, pT } = this;
    const dens = this.dens;
    for (let y = lipY; y < pT; y += 1)
      for (let x = wx0 - 2; x <= wx1 + 2; x += 1) dens[y * W + x] = 0;
    for (let p = 0; p < MAX_P; p += 1) {
      if (this.plife[p]! <= 0 || this.pkind[p] !== 0) continue;
      const x = Math.floor(this.px[p]!);
      const y = Math.floor(this.py[p]!);
      if (y >= lipY && y < pT && x >= wx0 - 2 && x <= wx1 + 2) {
        const i = y * W + x;
        dens[i] = Math.min(255, dens[i]! + 1);
      }
    }
    for (let y = lipY; y < pT; y += 1) {
      const fromBottom = pT - y;
      for (let x = wx0 - 2; x <= wx1 + 2; x += 1) {
        const i = y * W + x;
        const inCol = x >= wx0 && x <= wx1;
        const d = dens[i]!;
        if (!inCol) {
          if (d > 0) {
            this.oc[i] = d > 1 ? C_COLON : C_QUOTE;
            this.of[i] = FALL[d > 1 ? 1 : 0]!;
          }
          continue;
        }
        // Streaks scroll down the sheet; particle density brightens them.
        const s = hash2(x, y - tick, 71);
        const edge = x === wx0 || x === wx1;
        let v = 0.25 + s * 0.3 + d * 0.12 - (edge ? 0.15 : 0);
        let ch = FALL_CH.charCodeAt(Math.floor(s * FALL_CH.length));
        if (y === lipY) {
          ch = C_APPROX;
          v = 0.7;
        } else if (fromBottom <= 2) {
          ch = s < 0.4 ? C_STAR : s < 0.7 ? CH.light : code("%");
          v = 0.75 + s * 0.25;
        }
        this.oc[i] = ch;
        this.of[i] = pick(FALL, v);
        this.ob[i] = FALL_BG[s > 0.55 && !edge ? 1 : 0]!;
      }
    }
    // Churning white water where the sheet plunges into the pool.
    for (let y = pT; y <= pT + 1; y += 1) {
      for (let x = wx0 - 1; x <= wx1 + 1; x += 1) {
        const i = y * W + x;
        if (this.type[i] !== T_POND) continue;
        const s = hash2(x, y + tick * 3, 72);
        const edge = x < wx0 || x > wx1 || y > pT;
        if (edge && s < 0.4) continue;
        this.oc[i] =
          s < 0.3
            ? C_STAR
            : s < 0.55
              ? C_APPROX
              : s < 0.8
                ? CH.light
                : code("%");
        this.of[i] = FALL[edge ? 2 : 3]!;
      }
    }
  }

  drawReeds() {
    const W = this.W;
    const H = this.H;
    for (let k = 0; k < this.reeds.length; k += 1) {
      const x0 = this.reeds[k]!;
      const base = this.bankTop[x0]!;
      const tall = 1 + Math.floor(hash2(x0, 1, 91) * 2.5);
      const lean = this.wind[x0]! * 1.2;
      for (let s = 0; s <= tall; s += 1) {
        const y = base - s;
        const off = Math.round(lean * (s / tall) * (s / tall) * 1.5);
        const x = x0 + off;
        if (y < 0 || y >= H || x < 0 || x >= W) continue;
        const i = y * W + x;
        const l = lean * (0.3 + s / tall);
        const top = s === tall;
        if (top && hash2(x0, 2, 92) < 0.5) {
          this.oc[i] = code("I");
          this.of[i] = CATTAIL;
        } else {
          this.oc[i] = l > 0.35 ? C_SLASH : l < -0.35 ? C_BSLASH : C_BAR;
          this.of[i] = REED[top ? 2 : s > tall / 2 ? 1 : 0]!;
        }
      }
    }
  }

  drawParticles() {
    const W = this.W;
    for (let p = 0; p < MAX_P; p += 1) {
      if (this.plife[p]! <= 0 || this.pkind[p] !== 1) continue;
      const x = Math.floor(this.px[p]!);
      const y = Math.floor(this.py[p]!);
      if (x < 0 || y < 0 || x >= W || y >= this.H) continue;
      const i = y * W + x;
      const up = this.pvy[p]! < 0;
      this.oc[i] = up ? C_QUOTE : this.plife[p]! < 0.2 ? C_DOT : C_COMMA;
      this.of[i] = FALL[this.plife[p]! > 0.4 ? 3 : 2]!;
    }
  }

  drawMist() {
    const W = this.W;
    const H = this.H;
    const x0 = Math.max(1, this.wx0 - 14);
    const x1 = Math.min(W - 2, this.wx1 + 18);
    for (
      let y = Math.max(1, this.lipY);
      y <= Math.min(H - 2, this.pT + 5);
      y += 1
    ) {
      for (let x = x0; x <= x1; x += 1) {
        const i = y * W + x;
        const m = this.mist[i]!;
        if (m < 0.05) continue;
        const v = clamp((m - 0.05) * 4.5);
        // Thin mist only fills empty cells; thick mist veils everything.
        const sheet = x >= this.wx0 && x <= this.wx1 && y < this.pT;
        if (
          sheet
            ? v > 0.85
            : this.oc[i] === 32 || this.oc[i] === C_DOT || v > 0.3
        ) {
          this.oc[i] = MIST_CH.charCodeAt(
            Math.min(MIST_CH.length - 1, Math.floor(v * MIST_CH.length)),
          );
          this.of[i] = pick(MIST, v);
        }
      }
    }
  }

  drawFireflies() {
    const W = this.W;
    for (let f = 0; f < N_FLY; f += 1) {
      const b = this.flyBright(f);
      if (b < 0.05) continue;
      const x = Math.floor(this.fx[f]!);
      const y = Math.floor(this.fy[f]!);
      const i = y * W + x;
      this.oc[i] = b > 0.6 ? C_STAR : b > 0.25 ? code("•") : C_DOT;
      this.of[i] = pick(FIREFLY, b * 1.2);
      if (b > 0.6 && this.type[i] !== T_POND && this.type[i] !== T_MOON)
        this.ob[i] = GLOW_BG;
    }
  }

  drawKnight() {
    const W = this.W;
    const H = this.H;
    const x = Math.round(this.kx);
    const fy = Math.round(this.ky);
    const d = this.kdir;
    const walking = this.kmode !== 1;
    const frame = Math.floor(this.kstep * 2.2) & 1;
    const put = (cx: number, cy: number, ch: number, fg: number) => {
      if (cx < 0 || cy < 0 || cx >= W || cy >= H) return;
      const i = cy * W + cx;
      this.oc[i] = ch;
      this.of[i] = fg;
      if (this.type[i] === T_SKY) this.ob[i] = 0;
    };
    const inWater = this.type[fy * W + x] === T_POND;
    // legs
    if (inWater) put(x, fy, C_APPROX, FALL[2]!);
    else put(x, fy, walking && frame ? code("Λ") : code("л"), ROCK[4]!);
    // body, shield behind, sword in front
    put(x, fy - 1, code("Ħ"), KNIGHT);
    put(x - d, fy - 1, d > 0 ? code("[") : code("]"), ROCK[4]!);
    put(x + d, fy - 1, d > 0 ? C_SLASH : C_BSLASH, KNIGHT);
    // helmet with plume streaming behind
    put(x, fy - 2, code("ô"), KNIGHT);
    const flap = Math.sin(this.t * 9) > 0 || !walking;
    put(x - d, fy - 2, flap ? C_TILDE : C_DASH, PLUME);
    // sword tip, catching moonlight now and then
    const glint = this.kglint > 0 || Math.sin(this.t * 1.7) > 0.97;
    put(
      x + d * 2,
      fy - 2,
      glint ? C_STAR : d > 0 ? C_QUOTE : code("`"),
      glint ? FALL[3]! : ROCK[4]!,
    );
  }
}

class PondScene implements AsciiScene {
  sim: Pond | null = null;
  acc = 0;
  constructor(private prm: SceneParams) {}

  init(grid: AsciiGrid) {
    this.sim = new Pond(4127);
    this.sim.init(grid.cols, grid.rows);
    this.acc = 0;
    // Warm up so the falls and the pond are already in motion.
    for (let s = 0; s < 90; s += 1) this.sim.step(this.prm);
  }

  update(
    grid: AsciiGrid,
    _timeMs: number,
    dtMs: number,
    pointer: PointerInput,
  ) {
    if (!this.sim || this.sim.W !== grid.cols || this.sim.H !== grid.rows)
      this.init(grid);
    const sim = this.sim!;
    this.acc += Math.min(100, Math.max(0, dtMs)) / 1000;
    sim.pointer(pointer);
    let steps = 0;
    while (this.acc >= DT && steps < 6) {
      sim.step(this.prm);
      this.acc -= DT;
      steps += 1;
    }
    if (steps === 6) this.acc = 0;
    sim.draw(grid);
  }

  staticFrame(grid: AsciiGrid) {
    const sim = new Pond(4127);
    sim.init(grid.cols, grid.rows);
    for (let s = 0; s < 300; s += 1) sim.step(this.prm);
    sim.draw(grid);
  }
}

const pond: SceneDef = {
  id: "pond",
  title: "Waterfall pond",
  caption:
    "A moonlit forest glade where a waterfall pours off a cliff into a rippling pond, fireflies drift over swaying grass and a tiny knight wanders the shore.",
  physics: [
    "2D wave equation on the pond heightfield: v += (avg − h)·c², v *= damping, h += v",
    "Shore and rocks reflect (Neumann boundary); weaker vertical coupling for perspective",
    "Falling water: ballistic particles that splash impulses, spray and mist into the pond",
    "Knight: gravity + ground follow, pushes a bow wave when wading",
    "Fireflies steer on smooth noise; grass and reeds bend to a travelling wind field",
  ],
  hint: "hover the water to drag a wake, click to drop a stone",
  colors: pal.colors,
  params: [
    {
      key: "damping",
      label: "damping",
      min: 0.96,
      max: 0.999,
      step: 0.001,
      value: 0.99,
    },
    {
      key: "speed",
      label: "wave speed",
      min: 0.1,
      max: 0.9,
      step: 0.01,
      value: 0.5,
    },
    {
      key: "flow",
      label: "falls flow",
      min: 0,
      max: 1,
      step: 0.01,
      value: 0.6,
    },
    { key: "wind", label: "wind", min: 0, max: 1, step: 0.01, value: 0.35 },
  ],
  fps: 30,
  create: (params) => new PondScene(params),
};

export default pond;

// Campfire: a log fire at night. The flames are a "doom fire" heat
// automaton on a square sub-pixel grid (cols × rows·2); sparks and smoke
// are pooled particles riding a buoyant plume plus curl noise; the fire's
// total heat drives a flickering point light that tints the whole camp.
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
  rng,
  SceneColors,
  smoothstep,
} from "./kit";
import type { SceneDef, SceneParams } from "./types";

// ---- palette (≤ 80) -------------------------------------------------------
const pal = new SceneColors();
const SKY = pal.ramp(
  ["#03040b", "#070a1a", "#0c1028", "#131634", "#1b1a3e", "#271f46"],
  6,
);
const STAR = pal.ramp(["#2a3060", "#6f78b0", "#c3c8f0", "#ffffff"], 4);
// Ridges and the far treeline, darkest (near) to fog-lit (far).
const HILL = pal.ramp(
  ["#06060e", "#0c0c1b", "#14142a", "#1e1c3a", "#2b284e", "#3e3966"],
  6,
);
const GROUND = pal.ramp(
  [
    "#07080f",
    "#0c0f1b",
    "#141523",
    "#211a21",
    "#34211b",
    "#55321c",
    "#86501f",
    "#be7832",
    "#e8a44c",
  ],
  12,
);
const TENT = pal.ramp(
  ["#0a0911", "#1d192a", "#3d2d30", "#7a4d30", "#c27f40", "#f4c47c"],
  7,
);
const WOOD = pal.ramp(
  ["#090708", "#22150f", "#4f2e17", "#8a4e22", "#c97a34", "#f2ac52"],
  7,
);
const PINE = pal.ramp(
  ["#03060a", "#08120f", "#10231b", "#1d3a26", "#46562a", "#8e7a3a"],
  6,
);
const FIGURE = pal.ramp(
  ["#040408", "#121019", "#3e2621", "#a35d33", "#f6b06a"],
  5,
);
const STONE = pal.ramp(["#0b0b10", "#3a3236", "#8a7262", "#e0b894"], 4);
const FIRE = pal.ramp(
  [
    "#140302",
    "#420904",
    "#821606",
    "#b82c08",
    "#e04c0e",
    "#f77a1a",
    "#ffa82e",
    "#ffcc4a",
    "#ffe88e",
    "#fffae2",
  ],
  16,
);
const SMOKE = pal.ramp(["#1b1a23", "#33313b", "#4f4d56", "#6e6c72"], 4);
const HUD_C = pal.add("#6b6478");

// Materials of the static set; each maps a lit brightness to a ramp.
const M_SKY = 0;
const M_HILL = 1; // ridges + treeline: fixed colours from bfg/bbg, unlit
const M_GROUND = 3;
const M_TENT = 4;
const M_DOOR = 5;
const M_PINE = 6;
const M_WOOD = 7;
const M_FIGURE = 8;
const M_STONE = 9;
const M_EMBER = 10;
const RAMPS: readonly (readonly number[])[] = [
  SKY,
  HILL,
  HILL,
  GROUND,
  TENT,
  TENT,
  PINE,
  WOOD,
  FIGURE,
  STONE,
  FIRE,
];

const SMOKE_CH = " .:~~";
const GRASS_CH = " .,'`\"";
const PINE_CH = " .:^*"; // needle texture by lit brightness
const CANVAS_CH = " .,:;";
const C = (s: string) => s.charCodeAt(0);

const STEP = 1 / 60; // physics step, seconds
const MAX_SPARKS = 220;
const MAX_SMOKE = 90;
const COOL_N = 64; // cooling-map tile size (power of two)
const FLAME_PX = 1.05; // heat that maps to the white-hot top of the ramp

const pick = (ramp: readonly number[], v: number) =>
  ramp[v <= 0 ? 0 : v >= 1 ? ramp.length - 1 : (v * ramp.length) | 0]!;

const glyphAt = (s: string, v: number) =>
  s.charCodeAt(v <= 0 ? 0 : v >= 1 ? s.length - 1 : (v * s.length) | 0);

// Seated figure on a log, facing left (toward the fire), in sub-pixels:
// '#' body, 'w' log. Two pixel rows per cell.
const FIGURE_PX = [
  ".....###......",
  "....#####.....",
  "....#####.....",
  ".....####.....",
  "....######....",
  "...########...",
  "..##########..",
  ".##..#######..",
  "##...#######..",
  "....########..",
  "..##########..",
  "..##########..",
  "..##....####..",
  "..##.....##...",
  "wwwwwwwwwwwwww",
  "wwwwwwwwwwwwww",
];

export class Camp {
  cols = 0;
  rows = 0;
  // static set
  mat = new Uint8Array(0);
  ch = new Uint16Array(0);
  shade = new Float32Array(0);
  recv = new Float32Array(0);
  fall = new Float32Array(0); // radial light falloff from the fire
  bfg = new Uint8Array(0); // fixed colours for unlit backdrop cells
  bbg = new Uint8Array(0);
  // seated figure: per sub-pixel 0 none, 1 body, 2 rim (fire side), 3 log
  sprX = 0;
  sprY = 0; // top cell row
  sprW = 0;
  sprH = 0; // cells
  spr = new Uint8Array(0);
  // fire automaton on the sub-pixel grid
  pw = 0;
  ph = 0;
  heat = new Float32Array(0);
  cool = new Float32Array(COOL_N * COOL_N);
  fx = 0; // fire centre column
  by = 0; // log row (cells)
  lw = 0; // half-width of the fuel bed (cells)
  x0 = 0;
  x1 = 0;
  yTop = 0; // first simulated pixel row
  horizon = 0;
  hf = 0; // nominal flame height in pixels (1/3 of the frame)
  // stars
  starI = new Int32Array(0);
  starP = new Float32Array(0);
  starB = new Float32Array(0);
  // particles
  sx = new Float32Array(MAX_SPARKS);
  sy = new Float32Array(MAX_SPARKS);
  svx = new Float32Array(MAX_SPARKS);
  svy = new Float32Array(MAX_SPARKS);
  st = new Float32Array(MAX_SPARKS); // temperature 0..1, 0 = dead
  mx = new Float32Array(MAX_SMOKE);
  my = new Float32Array(MAX_SMOKE);
  mvx = new Float32Array(MAX_SMOKE);
  mvy = new Float32Array(MAX_SMOKE);
  mage = new Float32Array(MAX_SMOKE);
  mlife = new Float32Array(MAX_SMOKE); // 0 = dead
  smoke = new Float32Array(0); // per-cell smoke density
  cen = new Float32Array(0); // flame centroid per cell row
  // dynamic state
  t = 0;
  acc = 0;
  coolOff = 0;
  flick = 1;
  gust = 0;
  stoke = 0;
  wasDown = false;
  sparkAcc = 0;
  smokeAcc = 0;
  shoot = { x: 0, y: 0, vx: 0, vy: 0, life: 0, next: 4 };
  rand: () => number;

  constructor(seed: number) {
    this.rand = rng(seed);
  }

  init(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
    const n = cols * rows;
    this.mat = new Uint8Array(n);
    this.ch = new Uint16Array(n).fill(32);
    this.shade = new Float32Array(n);
    this.recv = new Float32Array(n);
    this.fall = new Float32Array(n);
    this.bfg = new Uint8Array(n);
    this.bbg = new Uint8Array(n);
    this.smoke = new Float32Array(n);
    this.cen = new Float32Array(rows);
    this.pw = cols;
    this.ph = rows * 2;
    this.heat = new Float32Array(this.pw * this.ph);
    this.st.fill(0);
    this.mlife.fill(0);

    // Scrolling cooling map: fbm, normalised to mean ≈ 1 (flame tongues).
    for (let y = 0; y < COOL_N; y += 1) {
      for (let x = 0; x < COOL_N; x += 1) {
        // periodic sampling so the tile wraps seamlessly
        const a = (x / COOL_N) * Math.PI * 2;
        const v = fbm(
          Math.cos(a) * 3.6 + 9,
          y * 0.22 + Math.sin(a) * 3.6,
          3,
          11,
        );
        const w = Math.abs(((y + 0.5) / COOL_N) * 2 - 1); // vertical seam blend
        const v2 = fbm(
          Math.cos(a) * 3.6 + 9,
          (y + COOL_N) * 0.22 + Math.sin(a) * 3.6,
          3,
          11,
        );
        const vv = v * (1 - w * w) + v2 * w * w;
        this.cool[y * COOL_N + x] = clamp((vv - 0.25) * 3.2, 0.3, 2.4);
      }
    }
    this.build();
  }

  /** Lays out the static set: sky, ridges, treeline, ground, tent, pines,
   *  logs and the seated figure. */
  build() {
    const { cols: W, rows: R } = this;
    const horizon = Math.round(R * 0.64);
    this.horizon = horizon;
    this.fx = Math.round(W * 0.5);
    this.by = Math.round(R * 0.8);
    this.lw = Math.max(4, Math.round(W * 0.065));
    this.hf = (R * 2) / 3;
    const fw = Math.round(W * 0.3);
    this.x0 = Math.max(1, this.fx - fw);
    this.x1 = Math.min(W - 2, this.fx + fw);
    this.yTop = Math.max(0, this.by * 2 - Math.round(this.hf * 1.9));

    const set = (
      x: number,
      y: number,
      m: number,
      c: number,
      sh: number,
      rc: number,
    ) => {
      if (x < 0 || y < 0 || x >= W || y >= R) return;
      const i = y * W + x;
      this.mat[i] = m;
      this.ch[i] = c;
      this.shade[i] = sh;
      this.recv[i] = rc;
    };
    const back = (x: number, y: number, c: number, fg: number, bg: number) => {
      const i = y * W + x;
      this.mat[i] = M_HILL;
      this.ch[i] = c;
      this.bfg[i] = fg;
      this.bbg[i] = bg;
    };

    // Ridge profiles: a fog-lit far range, a darker mid range, then a
    // ragged treeline along the horizon.
    const far = new Float32Array(W);
    const mid = new Float32Array(W);
    const trees = new Float32Array(W);
    for (let x = 0; x < W; x += 1) {
      const u = x / W;
      far[x] =
        horizon -
        3 -
        clamp((fbm(u * 4.2, 1.7, 4, 5) - 0.28) * 2.2) * R * 0.3 -
        Math.max(0, 1 - Math.abs(u - 0.27) * 5) * R * 0.08;
      mid[x] =
        horizon -
        2 -
        clamp((fbm(u * 6 + 40, 9.1, 3, 7) - 0.3) * 2.3) * R * 0.15;
      trees[x] = horizon - 1;
    }
    // a ragged treeline: overlapping little conifers of hashed size
    for (let k = -2; k < W + 2; k += 1) {
      if (hash2(k, 4, 13) > 0.3) continue;
      const th =
        1 + hash2(k, 0, 13) * 3.6 * (0.6 + 0.4 * noise2(k * 0.08, 2, 14));
      for (let dx = -6; dx <= 6; dx += 1) {
        const x = k + dx;
        if (x < 0 || x >= W) continue;
        const top = horizon - 1 - (th - Math.abs(dx) * 0.55);
        if (top < trees[x]!) trees[x] = top;
      }
    }
    const slope = (p: Float32Array, x: number) =>
      p[Math.min(W - 1, x + 1)]! - p[Math.max(0, x - 1)]!;

    // Milky Way: a soft diagonal band of dust across the sky.
    const mw = (x: number, y: number) => {
      const u = x / W;
      const v = y / Math.max(1, horizon);
      const d = v - (0.02 + u * 0.85);
      return Math.exp(-(d * d) / 0.035);
    };

    for (let y = 0; y < R; y += 1) {
      const skyV = clamp(y / Math.max(1, horizon - 1));
      for (let x = 0; x < W; x += 1) {
        const i = y * W + x;
        const h = hash2(x, y, 77);
        if (y >= horizon) {
          // grass and dirt, denser near the fire, textured by noise
          const n = fbm(x * 0.12, y * 0.45, 3, 19);
          const g = clamp((n - 0.35) * 2.2 + h * 0.35);
          set(x, y, M_GROUND, glyphAt(GRASS_CH, g), g * 0.08, 1);
          continue;
        }
        if (y >= trees[x]!) {
          const top = y < trees[x]! + 1;
          const d = slope(trees, x);
          const c = top
            ? C(d < -0.3 ? "/" : d > 0.3 ? "\\" : "^")
            : h < 0.18
              ? C("^")
              : h < 0.3
                ? C(".")
                : 32;
          back(x, y, c, HILL[2]!, HILL[0]!);
          continue;
        }
        if (y >= mid[x]!) {
          const top = y < mid[x]! + 1;
          const fog = smoothstep(mid[x]!, trees[x]!, y);
          const d = slope(mid, x);
          const c = top
            ? C(d < -0.4 ? "/" : d > 0.4 ? "\\" : "_")
            : h < 0.2 + fog * 0.3
              ? C(fog > 0.5 ? "-" : h < 0.08 ? "^" : ".")
              : 32;
          back(
            x,
            y,
            c,
            top ? HILL[4]! : HILL[3]!,
            HILL[1 + (fog > 0.55 ? 1 : 0)]!,
          );
          continue;
        }
        if (y >= far[x]!) {
          const top = y < far[x]! + 1;
          const depth = y - far[x]!;
          const fog = smoothstep(far[x]!, mid[x]!, y);
          const d = slope(far, x);
          // moonlit snow on the high slopes, fog pooling lower down
          const snow =
            depth < 2.5 && far[x]! < horizon - R * 0.2 && h < 0.7 - depth * 0.2;
          const c = top
            ? C(d < -0.4 ? "/" : d > 0.4 ? "\\" : "^")
            : snow
              ? C(d < 0 ? "/" : d > 0 ? "\\" : ":")
              : fog > 0.55
                ? h < 0.35
                  ? C("~")
                  : 32
                : noise2(x * 0.35, y * 1.1, 29) > 0.56
                  ? C(d < 0 ? "/" : "\\")
                  : h < 0.12
                    ? C(".")
                    : 32;
          // facets: slopes turned toward the moon (upper right) are paler
          const face =
            far[Math.min(W - 1, x + 3)]! -
            far[Math.max(0, x - 3)]! +
            (noise2(x * 0.3, y * 0.6, 37) - 0.5) * 3;
          const lit = face > 0.4 || fog > 0.6;
          back(
            x,
            y,
            c,
            top || snow ? HILL[5]! : HILL[lit ? 5 : 4]!,
            HILL[lit ? 4 : fog > 0.3 ? 3 : 2]!,
          );
          continue;
        }
        // sky: gradient to a hazy horizon, Milky Way dust
        const band = mw(x, y);
        const dust = band * fbm(x * 0.09, y * 0.3, 3, 23);
        const sv = skyV * skyV * skyV * 0.9;
        this.mat[i] = M_SKY;
        this.bbg[i] = pick(SKY, sv);
        if (dust > 0.18 && h < dust * 1.5) {
          this.ch[i] = C(dust > 0.48 && h < 0.25 ? ":" : ".");
          this.bfg[i] = STAR[dust > 0.45 ? 1 : 0]!;
        } else {
          this.ch[i] = 32;
          this.bfg[i] = STAR[0]!;
        }
      }
    }

    // Stars: hashed points in the sky, thicker inside the Milky Way.
    const si: number[] = [];
    for (let y = 0; y < horizon; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const i = y * W + x;
        if (this.mat[i] !== M_SKY || this.ch[i] !== 32) continue;
        const p = 0.035 * (1 - (y / horizon) * 0.6) + mw(x, y) * 0.05;
        if (hash2(x, y, 3) < p) si.push(i);
      }
    }
    this.starI = Int32Array.from(si);
    this.starP = Float32Array.from(si, (i) => hash2(i, 1, 9) * 6.283);
    this.starB = Float32Array.from(
      si,
      (i) => 0.25 + 0.75 * hash2(i, 2, 9) ** 3,
    );

    // Pines: solid tiered silhouettes; the fire-facing side catches light.
    const pine = (cx: number, base: number, height: number, maxW: number) => {
      const trunkH = Math.max(2, Math.round(height * 0.12));
      const apex = base - height;
      const canopy = height - trunkH;
      const tiers = Math.max(3, Math.round(height / 5));
      for (let y = Math.max(0, apex); y <= base - trunkH; y += 1) {
        const t = (y - apex) / canopy;
        const tp = t * tiers;
        const tierT = tp - Math.floor(tp);
        const hw = maxW * (0.1 + 0.9 * t) * (0.5 + 0.5 * tierT);
        for (let x = Math.floor(cx - hw); x <= Math.ceil(cx + hw); x += 1) {
          const dx = x - cx;
          if (Math.abs(dx) > hw + 0.3) continue;
          const edgeL = dx < -hw + 1;
          const edgeR = dx > hw - 1;
          const tip = tierT > 0.78 && (edgeL || edgeR);
          const c =
            y === apex
              ? C("^")
              : tip
                ? C(edgeL ? "/" : "\\")
                : edgeL
                  ? C("/")
                  : edgeR
                    ? C("\\")
                    : 0; // filled from brightness at draw time
          const face = Math.sign(this.fx - cx) * dx;
          const rim = clamp(face / Math.max(1, hw));
          set(
            x,
            y,
            M_PINE,
            c,
            0.08 + 0.16 * tierT + 0.06 * hash2(x, y, 5),
            0.25 + 0.75 * rim,
          );
        }
      }
      for (let y = base - trunkH + 1; y <= base; y += 1) {
        set(Math.round(cx), y, M_WOOD, C("|"), 0.08, 0.8);
        if (height > R * 0.4)
          set(Math.round(cx) + 1, y, M_WOOD, C("|"), 0.05, 0.6);
      }
    };
    pine(W * 0.035, Math.round(R * 0.76), Math.round(R * 0.66), R * 0.34);
    pine(W * 0.125, Math.round(R * 0.7), Math.round(R * 0.4), R * 0.2);
    pine(W * 0.86, Math.round(R * 0.78), Math.round(R * 0.64), R * 0.34);
    pine(W * 0.965, Math.round(R * 0.73), Math.round(R * 0.5), R * 0.26);
    pine(W * 0.75, Math.round(R * 0.69), Math.round(R * 0.3), R * 0.15);

    // Tent: an A-frame left of the fire, open door facing the fire.
    {
      const tx = Math.round(W * 0.25);
      const base = Math.round(R * 0.79);
      const th = Math.max(5, Math.round(R * 0.27));
      const hw = th * 1.5;
      for (let y = base - th; y <= base; y += 1) {
        const t = (y - (base - th)) / th;
        const w = hw * t;
        for (let x = Math.floor(tx - w); x <= Math.ceil(tx + w); x += 1) {
          const dx = x - tx;
          if (Math.abs(dx) > w + 0.5) continue;
          // the fire-facing (right) panel is lit, the far one in shadow
          const lit = dx > 0 ? 0.8 + 0.4 * (dx / Math.max(1, w)) : 0.35;
          let c: number;
          let m = M_TENT;
          let sh = dx > 0 ? 0.16 : 0.08;
          const doorW = w * 0.62;
          if (y === base - th) c = C("A");
          else if (dx <= -w + 0.5) c = C("/");
          else if (dx >= w - 0.5) c = C("\\");
          else if (Math.abs(dx) < 0.5) c = C("|");
          else if (t > 0.38 && dx > 0.5 && dx < doorW) {
            // open door flap: dark interior with a warm sleeping bag
            m = M_DOOR;
            c = y === base ? C("_") : t > 0.8 && dx < doorW - 1.5 ? C("=") : 32;
            sh = t > 0.8 ? 0.12 : 0.02;
          } else if (t > 0.38 && dx >= doorW && dx < doorW + 1)
            c = C("\\"); // flap edge
          else if (y === base) c = C("_");
          else c = 0; // canvas texture from brightness at draw time
          set(x, y, m, c, sh, m === M_DOOR ? 0.25 : lit);
        }
      }
      // guy lines and pegs
      for (let k = 1; k <= 3; k += 1) {
        set(
          Math.round(tx - hw - k),
          base - th + Math.round(th * 0.5) + k,
          M_TENT,
          C("'"),
          0.05,
          0.3,
        );
        set(
          Math.round(tx + hw + k),
          base - th + Math.round(th * 0.5) + k,
          M_TENT,
          C("`"),
          0.05,
          0.8,
        );
      }
    }

    // Stone ring, logs and ember bed.
    {
      const { fx, by, lw } = this;
      for (let x = fx - lw - 2; x <= fx + lw + 2; x += 1) {
        const dx = x - fx;
        const edge = Math.abs(dx) >= lw;
        set(
          x,
          by + 1,
          edge ? M_STONE : M_EMBER,
          edge
            ? C(hash2(x, 1, 2) < 0.5 ? "o" : "O")
            : hash2(x, by, 6) < 0.5
              ? C(",")
              : C("~"),
          edge ? 0.12 : 0.3,
          1,
        );
        if (Math.abs(dx) <= lw + 1)
          set(
            x,
            by,
            M_WOOD,
            Math.abs(dx) === lw + 1
              ? C(dx < 0 ? "(" : ")")
              : dx % 4 === 0
                ? C("#")
                : C("="),
            0.15,
            1,
          );
      }
      set(fx - lw - 2, by, M_STONE, C("@"), 0.12, 1);
      set(fx + lw + 2, by, M_STONE, C("@"), 0.12, 1);
      set(fx - lw - 3, by + 1, M_STONE, C("o"), 0.08, 0.8);
      set(fx + lw + 3, by + 1, M_STONE, C("o"), 0.08, 0.8);
      // leaning sticks
      for (let k = 1; k <= 2; k += 1) {
        set(fx - lw + k - 1, by - k, M_WOOD, C("\\"), 0.12, 1);
        set(fx + lw - k + 1, by - k, M_WOOD, C("/"), 0.12, 1);
      }
    }

    // Figure on a log to the right, toasting something on a stick: a
    // half-block silhouette rim-lit on the fire side.
    {
      const pw = FIGURE_PX[0]!.length;
      const phx = FIGURE_PX.length;
      this.sprW = pw;
      this.sprH = phx / 2;
      this.sprX = this.fx + this.lw + Math.max(9, Math.round(W * 0.07));
      this.sprY = this.by + 1 - this.sprH;
      this.spr = new Uint8Array(pw * phx);
      for (let py = 0; py < phx; py += 1) {
        const row = FIGURE_PX[py]!;
        for (let px = 0; px < pw; px += 1) {
          const c = row[px];
          if (c === "w") this.spr[py * pw + px] = 3;
          else if (c === "#") {
            const left = px > 0 ? row[px - 1] : ".";
            const up = py > 0 ? FIGURE_PX[py - 1]![px] : ".";
            this.spr[py * pw + px] = left === "." || up === "." ? 2 : 1;
          }
        }
      }
      // the toasting stick reaches from the hands toward the flames
      const hy = this.sprY + 4;
      const hx = this.sprX - 1;
      const len = Math.max(4, hx - (this.fx + this.lw - 1));
      for (let k = 1; k <= len; k += 1) {
        const y = hy - Math.floor(k / 4);
        set(hx - k, y, M_WOOD, k % 4 === 0 ? C("'") : C("-"), 0.1, 1);
      }
      set(
        hx - len - 1,
        hy - Math.floor((len + 1) / 4),
        M_FIGURE,
        C("o"),
        0.3,
        1,
      );
    }

    // Radial light falloff (cells are 1:2, so dy counts double).
    const cy = this.by - 2;
    const rad = Math.max(10, W * 0.2);
    for (let y = 0; y < R; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const dx = (x - this.fx) / rad;
        const dy = ((y - cy) * 2) / rad;
        this.fall[y * W + x] = 1.25 / (1 + (dx * dx + dy * dy) * 1.3);
      }
    }
  }

  // ---- physics ------------------------------------------------------------

  step(p: SceneParams, pointer: PointerInput) {
    const dt = STEP;
    const fuel = clamp(p.fuel ?? 1, 0.2, 2);
    const buoy = clamp(p.buoyancy ?? 1, 0, 3);
    const rate = clamp(p.sparks ?? 1, 0, 3);
    const r = this.rand;
    this.t += dt;

    // Pointer: a gust blowing away from the pointer, strongest close by.
    let gTarget = 0;
    if (pointer.active) {
      const dx = pointer.x - this.fx;
      const ad = Math.abs(dx);
      gTarget =
        -Math.sign(dx) *
        smoothstep(0, this.lw * 0.8, ad) *
        (1 - 0.6 * smoothstep(this.lw, this.cols * 0.45, ad)) *
        1.3;
    }
    this.gust += (gTarget - this.gust) * (1 - Math.exp(-dt * 4));
    const down = !!pointer.down;
    if (down) this.stoke = Math.min(1.2, this.stoke + dt * 2.5);
    this.stoke *= Math.exp(-dt * 0.9);
    // natural gusting on top of the slider: slow noise
    const wind =
      clamp(p.wind ?? 0, -2, 2) +
      this.gust +
      (noise2(this.t * 0.35, 0.5, 21) - 0.5) * 0.25;

    // --- fire automaton: each pixel pulls heat from below, drifted by wind
    const { pw, heat, cool, x0, x1 } = this;
    const base = this.by * 2;
    const kd = (2.8 / (this.hf * fuel)) * (1 - 0.35 * Math.min(1, this.stoke));
    const drift = wind * 0.55;
    this.coolOff = (this.coolOff + 1) & (COOL_N - 1);
    const srcHeat = 1.3 + this.stoke * 0.4;
    for (let x = x0; x <= x1; x += 1) {
      const d = Math.abs(x - this.fx) / this.lw;
      const prof = d >= 1 ? 0 : 1 - d * d;
      const v =
        prof > 0 ? srcHeat * (0.6 + 0.5 * r()) * (0.45 + 0.55 * prof) : 0;
      heat[base * pw + x] = v;
      heat[(base + 1) * pw + x] = v;
    }
    let total = 0;
    const edgeK = kd * 1.6;
    for (let y = this.yTop; y < base; y += 1) {
      const row = y * pw;
      const lean = this.fx + drift * (base - y);
      const invW =
        1 / (this.lw * (1 - 0.35 * clamp((base - y) / (this.hf * 1.2))));
      // decay grows with height: a solid body that breaks into tongues
      const hr = (base - y) / this.hf;
      const kdy = kd * (0.45 + 1.3 * hr * hr);
      const below = row + pw;
      const crow = ((y + this.coolOff) & (COOL_N - 1)) * COOL_N;
      for (let x = x0; x <= x1; x += 1) {
        // Doom-style: pull from one random neighbour below (crisp flicker)
        let sx = Math.round(x - drift + (r() - 0.5) * 2.4);
        if (sx < x0) sx = x0;
        else if (sx > x1) sx = x1;
        const s = heat[below + sx]!;
        const e = Math.abs(x - lean) * invW;
        const edge = e < 0.55 ? 0 : (e - 0.55) * (e - 0.55);
        let v =
          s - r() * (kdy * cool[crow + (x & (COOL_N - 1))]! + edgeK * edge);
        if (v < 0.01) v = 0;
        heat[row + x] = v;
        total += v;
      }
    }
    // light flicker follows total heat (lightly low-passed)
    const ref = this.lw * 2 * this.hf * 0.42;
    this.flick += (clamp(total / ref, 0, 1.6) - this.flick) * 0.35;

    // plume: rising column of hot air above the fire, leaning with wind
    const windPx = wind * 26;
    const plumeU = 38 * (0.4 + 0.6 * this.flick) * (0.5 + 0.5 * buoy);

    // --- sparks
    if (down && !this.wasDown) this.burst(28);
    this.wasDown = down;
    this.sparkAcc += dt * rate * (14 + 30 * this.stoke) * this.flick;
    while (this.sparkAcc >= 1) {
      this.sparkAcc -= 1;
      this.emitSpark(windPx);
    }
    const cs = 0.06;
    for (let k = 0; k < MAX_SPARKS; k += 1) {
      const temp = this.st[k]!;
      if (temp <= 0) continue;
      const x = this.sx[k]!;
      const y = this.sy[k]!;
      const h = base - y;
      const lean = this.fx + drift * h;
      const sig = this.lw * (0.9 + h * 0.03);
      const pd = (x - lean) / sig;
      const up = plumeU * Math.exp(-pd * pd) * (h > 0 ? 1 : 0);
      // curl of a scrolling noise potential → divergence-free turbulence
      const nx = x * cs;
      const ny = y * cs + this.t * 0.6;
      const n0 = noise2(nx, ny, 31);
      const cx = (noise2(nx, ny + 0.25, 31) - n0) * 4 * 55;
      const cy = -(noise2(nx + 0.25, ny, 31) - n0) * 4 * 55;
      const ax = windPx + cx;
      const ay = -up + cy;
      const rvx = this.svx[k]! - ax;
      const rvy = this.svy[k]! - ay;
      const sp = Math.sqrt(rvx * rvx + rvy * rvy);
      const drag = 0.045 * sp; // quadratic drag
      let vx = this.svx[k]! - rvx * drag * dt;
      let vy = this.svy[k]! - rvy * drag * dt;
      vy += (-buoy * 70 * temp + 30 * (1 - temp)) * dt; // buoyancy vs gravity
      const lim = 120;
      vx = clamp(vx, -lim, lim);
      vy = clamp(vy, -lim, lim);
      this.svx[k] = vx;
      this.svy[k] = vy;
      this.sx[k] = x + vx * dt;
      this.sy[k] = y + vy * dt;
      const nt = temp - dt * (0.42 + 0.25 * ((k * 7) % 5) * 0.25);
      const ox = this.sx[k]!;
      const oy = this.sy[k]!;
      this.st[k] =
        nt <= 0 || ox < 0 || ox >= this.pw || oy < 0 || oy >= this.ph ? 0 : nt;
    }

    // --- smoke
    this.smokeAcc += dt * (5 + 6 * this.flick + 8 * this.stoke);
    while (this.smokeAcc >= 1) {
      this.smokeAcc -= 1;
      this.emitSmoke(windPx);
    }
    for (let k = 0; k < MAX_SMOKE; k += 1) {
      const life = this.mlife[k]!;
      if (life <= 0) continue;
      const age = this.mage[k]! + dt;
      const x = this.mx[k]!;
      const y = this.my[k]!;
      const nx = x * 0.035;
      const ny = y * 0.035 + this.t * 0.25;
      const n0 = noise2(nx, ny, 41);
      const cx = (noise2(nx, ny + 0.25, 41) - n0) * 4 * 30;
      const cy = -(noise2(nx + 0.25, ny, 41) - n0) * 4 * 30;
      const heatUp = 14 * buoy * Math.exp(-age * 0.6);
      const tx = windPx * 1.1 + cx;
      const ty = -6 - heatUp + cy;
      // linear drag toward the local air velocity
      const vx = this.mvx[k]! + (tx - this.mvx[k]!) * (1 - Math.exp(-dt * 1.6));
      const vy = this.mvy[k]! + (ty - this.mvy[k]!) * (1 - Math.exp(-dt * 1.6));
      this.mvx[k] = vx;
      this.mvy[k] = vy;
      this.mx[k] = x + vx * dt;
      this.my[k] = y + vy * dt;
      this.mage[k] = age;
      if (
        age >= life ||
        this.my[k]! < -6 ||
        this.mx[k]! < -10 ||
        this.mx[k]! > this.pw + 10
      )
        this.mlife[k] = 0;
    }

    // --- shooting star
    const s = this.shoot;
    if (s.life > 0) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.life -= dt;
    } else {
      s.next -= dt;
      if (s.next <= 0) {
        s.x = this.cols * (0.15 + 0.7 * r());
        s.y = this.rows * (0.03 + 0.15 * r());
        const dir = r() < 0.5 ? -1 : 1;
        s.vx = dir * (40 + 25 * r());
        s.vy = 10 + 8 * r();
        s.life = 0.55 + 0.3 * r();
        s.next = 7 + 10 * r();
      }
    }
  }

  emitSpark(windPx: number) {
    const r = this.rand;
    for (let k = 0; k < MAX_SPARKS; k += 1) {
      if (this.st[k]! > 0) continue;
      const base = this.by * 2;
      let x = this.fx;
      let y = base - 1;
      for (let tries = 0; tries < 4; tries += 1) {
        x = Math.round(this.fx + (r() - 0.5) * 2 * this.lw * 0.9);
        y = Math.round(base - 1 - r() * this.hf * 0.55);
        if (this.heat[y * this.pw + x]! > 0.35) break;
      }
      this.sx[k] = x + r() - 0.5;
      this.sy[k] = y;
      this.svx[k] = windPx * 0.4 + (r() - 0.5) * 30;
      this.svy[k] = -(25 + r() * 45);
      this.st[k] = 0.65 + 0.35 * r();
      return;
    }
  }

  burst(n: number) {
    const r = this.rand;
    for (let i = 0; i < n; i += 1) {
      this.emitSpark(0);
    }
    // stoked sparks get an extra kick
    for (let k = 0; k < MAX_SPARKS; k += 1) {
      if (this.st[k]! > 0.9) this.svy[k] = this.svy[k]! - 40 * r();
    }
  }

  emitSmoke(windPx: number) {
    const r = this.rand;
    for (let k = 0; k < MAX_SMOKE; k += 1) {
      if (this.mlife[k]! > 0) continue;
      const h = this.hf * (0.75 + 0.35 * r());
      this.mx[k] = this.fx + windPx * 0.02 * h + (r() - 0.5) * this.lw * 0.8;
      this.my[k] = this.by * 2 - h;
      this.mvx[k] = windPx * 0.5;
      this.mvy[k] = -10 - 6 * r();
      this.mage[k] = 0;
      this.mlife[k] = 3.5 + 3 * r();
      return;
    }
  }

  // ---- drawing --------------------------------------------------------------

  /** Background a cell shows behind anything painted over it. */
  under(i: number, m: number, x: number, y: number, L: number) {
    if (m <= M_HILL) return this.bbg[i]!;
    if (m === M_TENT)
      return pick(TENT, (this.shade[i]! + L * this.recv[i]!) * 0.45);
    if (m === M_DOOR) return TENT[this.shade[i]! > 0.05 ? 1 : 0]!;
    if (m === M_PINE)
      return pick(PINE, (this.shade[i]! + L * this.recv[i]!) * 0.32);
    if (y < this.horizon) return this.bbg[i]!;
    // ground: dithered so the light pool fades out in a stipple, not rings
    return pick(GROUND, 0.1 + L * 0.4 + (bayer8(x, y) - 0.5) * 0.12);
  }

  draw(grid: AsciiGrid) {
    const { cols: W, rows: R, heat, pw } = this;
    const n = W * R;
    const fl = this.flick * (0.92 + 0.08 * Math.sin(this.t * 23));

    // smoke density splat (cells)
    const sm = this.smoke;
    sm.fill(0);
    for (let k = 0; k < MAX_SMOKE; k += 1) {
      const life = this.mlife[k]!;
      if (life <= 0) continue;
      const a = this.mage[k]! / life;
      const dens = smoothstep(0, 0.12, a) * (1 - a) * 0.55;
      const rad = 0.8 + a * 3.2; // expands with age (cells)
      const cx = this.mx[k]!;
      const cy = this.my[k]! * 0.5;
      const xr = Math.ceil(rad);
      const yr = Math.ceil(rad * 0.5);
      const ix = Math.round(cx);
      const iy = Math.round(cy);
      for (let y = iy - yr; y <= iy + yr; y += 1) {
        if (y < 0 || y >= R) continue;
        for (let x = ix - xr; x <= ix + xr; x += 1) {
          if (x < 0 || x >= W) continue;
          const dx = (x - cx) / rad;
          const dy = ((y - cy) * 2) / rad;
          const q = 1 - (dx * dx + dy * dy);
          if (q > 0)
            sm[y * W + x] = sm[y * W + x]! + (dens * q) / (0.6 + a * 1.6);
        }
      }
    }

    // flame envelope: per cell row, the heat centroid (so gusts still
    // lean the fire) and a half-width that narrows with height, so the
    // body tapers to a point instead of filling a box
    const cen = this.cen;
    for (let y = 0; y < this.by; y += 1) {
      let sw = 0;
      let sx = 0;
      if (y * 2 >= this.yTop) {
        const row = y * 2 * pw;
        for (let x = this.x0; x <= this.x1; x += 1) {
          const h = heat[row + x]! + heat[row + pw + x]!;
          sw += h;
          sx += h * x;
        }
      }
      cen[y] = sw > 0.5 ? sx / sw : this.fx;
    }

    for (let i = 0; i < n; i += 1) {
      const m = this.mat[i]!;
      const x = i % W;
      const y = (i - x) / W;
      const L = this.fall[i]! * fl;
      // fire on top of everything above the logs: solid sub-pixels where
      // it is hot, thin glyph tongues where it is fading
      if (y < this.by && x >= this.x0 && x <= this.x1 && y * 2 >= this.yTop) {
        const a = heat[y * 2 * pw + x]!;
        const b = heat[(y * 2 + 1) * pw + x]!;
        // colour from a lightly blurred heat so the body reads as one
        // continuous gradient instead of per-pixel stripes
        const l = x > 0 ? x - 1 : x;
        const r = x < W - 1 ? x + 1 : x;
        const ra = y * 2 * pw;
        const rb = ra + pw;
        const hs =
          (a + b) * 0.3 +
          (heat[ra + l]! + heat[ra + r]! + heat[rb + l]! + heat[rb + r]!) * 0.1;
        // height above the logs as a fraction of the nominal flame height
        const hr = clamp(((this.by - y) * 2) / this.hf, 0, 1.6);
        const dxc = Math.abs(x - cen[y]!);
        // the silhouette licks: its half-width wobbles with rising noise,
        // so even a roaring fire keeps a tapering, flickering outline
        const lick = noise2(x * 0.42, (y * 2 + this.t * 13) * 0.16, 77);
        const half =
          this.lw * Math.max(0.12, 1.1 - 0.95 * hr) * (0.72 + 0.56 * lick);
        const env = 1 - smoothstep(half * 0.35, half * 1.05, dxc);
        // heat is tone-mapped (soft knee, never a hard clip) and then
        // capped by height: only a small, low core may reach white; the
        // body tops out at yellow, the tongues at orange and red
        const hrc = clamp(hr / 1.3);
        const core =
          (1 - smoothstep(0.03, 0.26, hr)) *
          (1 - smoothstep(0.12, 0.5, dxc / Math.max(1, half)));
        const cap = 0.46 + 0.28 * (1 - hrc) + 0.26 * core;
        // rising grain (per sub-pixel) and dark lanes that split the upper
        // body into separate tongues; tall flames thin out to strokes
        const ys = y * 2 + this.t * 20;
        const ga = noise2(x * 0.8, ys * 0.34, 91) - 0.5;
        const gb = noise2(x * 0.8, (ys + 1) * 0.34, 91) - 0.5;
        const gn = (ga + gb) * 0.5;
        const lane = smoothstep(0.12, 0.8, hr) * gn * 1.1;
        const fade = 1 - 0.5 * smoothstep(0.75, 1.5, hr);
        const tone = (h: number) => 1 - Math.exp(-2.1 * (h / FLAME_PX));
        const u = clamp((tone(hs) + lane) * env * fade);
        const col = (v: number, g: number) =>
          pick(FIRE, Math.min(cap, 0.14 + v * 0.92 + g * 0.34));
        if (u > 0.6) {
          // body: two sub-pixels per cell, each from its own heat and
          // grain, so the automaton's texture shows instead of a slab
          const ta = clamp((tone(a) * 0.5 + tone(hs) * 0.5 + lane) * env);
          const tb = clamp((tone(b) * 0.5 + tone(hs) * 0.5 + lane) * env);
          grid.setCode(i, CH.upper, col(ta, ga), col(tb, gb));
          continue;
        }
        if (u > 0.4) {
          // fringe: shade glyphs over a darker flame background
          const c = u > 0.53 ? CH.dark : u > 0.46 ? CH.medium : CH.light;
          grid.setCode(i, c, col(u + 0.08, gn), col(u * 0.55, gn));
          continue;
        }
        if (u > 0.1) {
          // tongues taper upward into tips and thin strokes
          const tip = a < b * 0.6;
          const c = tip
            ? C(u > 0.25 ? "^" : "'")
            : u > 0.3
              ? C("|")
              : u > 0.2
                ? C(":")
                : C(".");
          grid.setCode(
            i,
            c,
            col(u + 0.12, gn),
            u > 0.3 ? pick(FIRE, u * 0.3) : this.under(i, m, x, y, L),
          );
          continue;
        }
      }
      const s = sm[i]!;
      if (m <= M_HILL) {
        const bg = this.bbg[i]!;
        if (s > 0.06) {
          grid.setCode(
            i,
            SMOKE_CH.charCodeAt(Math.min(4, 1 + ((s * 6) | 0))),
            pick(SMOKE, s * 1.6 + L * 0.3),
            bg,
          );
          continue;
        }
        grid.setCode(i, this.ch[i]!, this.bfg[i]!, bg);
        continue;
      }
      if (m === M_GROUND) {
        const d = bayer8(x + 3, y + 5) - 0.5;
        grid.setCode(
          i,
          this.ch[i]!,
          pick(GROUND, 0.2 + this.shade[i]! + L * 0.8 + d * 0.1),
          this.under(i, m, x, y, L),
        );
        continue;
      }
      if (m === M_EMBER) {
        const e =
          0.35 + 0.35 * fl + 0.25 * (noise2(x * 0.7, this.t * 3, 51) - 0.5);
        grid.setCode(i, this.ch[i]!, pick(FIRE, e), pick(FIRE, e * 0.45));
        continue;
      }
      const v = this.shade[i]! + L * this.recv[i]!;
      const bg = this.under(i, m, x, y, L);
      if (m === M_PINE) {
        if (s > 0.12) {
          grid.setCode(
            i,
            SMOKE_CH.charCodeAt(Math.min(4, 1 + ((s * 6) | 0))),
            pick(SMOKE, s * 1.4),
            bg,
          );
          continue;
        }
        const c = this.ch[i]! || glyphAt(PINE_CH, v * 1.5);
        grid.setCode(i, c, pick(PINE, 0.12 + v), bg);
        continue;
      }
      if (m === M_TENT) {
        if (this.recv[i]! < 0.5) {
          // shadow panel: cool moonlight on the canvas and its edge
          const c =
            this.ch[i]! || glyphAt(CANVAS_CH, 0.35 + hash2(x, y, 8) * 0.4);
          const edge = this.ch[i]! !== 0;
          grid.setCode(i, c, HILL[edge ? 5 : 4]!, HILL[2]!);
          continue;
        }
        const c = this.ch[i]! || glyphAt(CANVAS_CH, v * 1.3);
        grid.setCode(i, c, pick(TENT, 0.1 + v), bg);
        continue;
      }
      grid.setCode(i, this.ch[i]!, pick(RAMPS[m]!, v), bg);
    }

    // seated figure: half-block silhouette, rim-lit toward the fire
    {
      const sw = this.sprW;
      for (let cy = 0; cy < this.sprH; cy += 1) {
        const y = this.sprY + cy;
        if (y < 0 || y >= R) continue;
        for (let cx = 0; cx < sw; cx += 1) {
          const x = this.sprX + cx - (sw >> 1);
          if (x < 0 || x >= W) continue;
          const i = y * W + x;
          const p0 = this.spr[cy * 2 * sw + cx]!;
          const p1 = this.spr[(cy * 2 + 1) * sw + cx]!;
          if (!p0 && !p1) continue;
          const L = this.fall[i]! * fl * (1 - (cx / sw) * 0.5);
          const col = (p: number) =>
            p === 3
              ? pick(WOOD, 0.2 + L * 0.5 * (1 - cx / sw))
              : p === 2
                ? pick(FIGURE, 0.45 + L * 0.6)
                : pick(FIGURE, 0.12 + L * 0.12);
          if (p0 && p1) grid.setCode(i, CH.upper, col(p0), col(p1));
          else if (p0) grid.setCode(i, CH.upper, col(p0), grid.bgs[i]!);
          else grid.setCode(i, CH.lower, col(p1), grid.bgs[i]!);
        }
      }
    }

    // stars twinkle (only where sky is still showing)
    for (let k = 0; k < this.starI.length; k += 1) {
      const i = this.starI[k]!;
      if (grid.chars[i] !== 32 || this.smoke[i]! > 0.06) continue;
      const b =
        this.starB[k]! *
        (0.6 +
          0.4 *
            Math.sin(this.t * (0.6 + this.starB[k]! * 1.3) + this.starP[k]!));
      const c = b > 0.75 ? C("*") : b > 0.45 ? C("+") : C(".");
      grid.setCode(i, c, pick(STAR, b), grid.bgs[i]!);
    }

    // shooting star with a fading trail
    const s = this.shoot;
    if (s.life > 0) {
      const len = 7;
      const sp = Math.hypot(s.vx, s.vy);
      for (let k = 0; k < len; k += 1) {
        const x = Math.round(s.x - (s.vx / sp) * k * 1.2);
        const y = Math.round(s.y - (s.vy / sp) * k * 0.6);
        if (x < 0 || y < 0 || x >= W || y >= R) continue;
        const i = y * W + x;
        if (this.mat[i] !== M_SKY) continue;
        const c = k === 0 ? C("*") : s.vx > 0 ? C("\\") : C("/");
        grid.setCode(
          i,
          k > 3 ? C("`") : c,
          pick(STAR, (1 - k / len) * Math.min(1, s.life * 3)),
          grid.bgs[i]!,
        );
      }
    }

    // sparks
    let live = 0;
    for (let k = 0; k < MAX_SPARKS; k += 1) {
      const temp = this.st[k]!;
      if (temp <= 0) continue;
      live += 1;
      const x = Math.round(this.sx[k]!);
      const y = (this.sy[k]! * 0.5) | 0;
      if (x < 0 || y < 0 || x >= W || y >= R) continue;
      const i = y * W + x;
      const c =
        temp > 0.75
          ? C("*")
          : temp > 0.5
            ? C("+")
            : temp > 0.28
              ? C(".")
              : C("`");
      grid.setCode(i, c, pick(FIRE, 0.3 + temp * 0.72), grid.bgs[i]!);
    }

    // corner readout, last
    const pct = Math.round(clamp(this.flick / 1.25) * 100);
    const text = W >= 100 ? `heat ${pct}%  sparks ${live}` : `heat ${pct}%`;
    hud(grid, hudRow(R), text, HUD_C);
  }
}

function makeScene(params: SceneParams): AsciiScene {
  let camp = new Camp(0xca4f);
  const idle: PointerInput = { x: 0, y: 0, active: false };
  const ensure = (grid: AsciiGrid) => {
    if (camp.cols !== grid.cols || camp.rows !== grid.rows)
      camp.init(grid.cols, grid.rows);
  };
  return {
    init(grid) {
      camp = new Camp(0xca4f);
      camp.init(grid.cols, grid.rows);
      for (let k = 0; k < 120; k += 1) camp.step(params, idle);
    },
    update(grid, _time, dtMs, pointer) {
      ensure(grid);
      camp.acc += Math.min(100, Math.max(0, dtMs)) / 1000;
      while (camp.acc >= STEP) {
        camp.acc -= STEP;
        camp.step(params, pointer);
      }
      camp.draw(grid);
    },
    staticFrame(grid) {
      const c = new Camp(0x5eed);
      c.init(grid.cols, grid.rows);
      for (let k = 0; k < 240; k += 1) c.step(params, idle);
      c.draw(grid);
    },
  };
}

const campfire: SceneDef = {
  id: "campfire",
  title: "Campfire",
  caption:
    "A log fire crackles at a night campsite, throwing sparks and smoke into a starry sky beside a tent, pine trees and a figure toasting something on a stick.",
  physics: [
    "flames: doom-fire heat automaton on a square sub-pixel grid; each pixel pulls heat from below, wind-drifted, minus random decay scaled by a scrolling fbm cooling map",
    "sparks: pooled particles with buoyancy ∝ temperature, gravity, quadratic drag against a plume updraft + curl-noise air field; they cool along the fire ramp",
    "smoke: slow particles relaxing toward wind + curl noise, expanding and fading as they age",
    "light: total flame heat (low-passed) drives an inverse-square-ish point light that tints ground, logs, tent, trees and figure",
  ],
  hint: "move to blow the flames, press to stoke",
  colors: pal.colors,
  params: [
    { key: "fuel", label: "fuel", min: 0.3, max: 1.6, step: 0.05, value: 1 },
    { key: "wind", label: "wind", min: -1, max: 1, step: 0.05, value: 0.12 },
    {
      key: "sparks",
      label: "spark rate",
      min: 0,
      max: 2.5,
      step: 0.05,
      value: 1,
    },
    {
      key: "buoyancy",
      label: "buoyancy",
      min: 0.2,
      max: 2,
      step: 0.05,
      value: 1,
    },
  ],
  fps: 30,
  create: makeScene,
};

export default campfire;

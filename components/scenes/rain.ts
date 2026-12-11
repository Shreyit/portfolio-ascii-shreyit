// Rain city: a wet street at night. Rain is a particle pool with gravity,
// linear drag toward a terminal velocity and a gusting wind, in three depth
// layers. Impacts throw ballistic splash droplets and kick a thin 2D wave
// equation on the street, whose slopes bend the mirrored neon and windows in
// the puddles. Lightning is a forking random walk with an exponential flash
// and a delayed thunder shake. Everything is drawn as (family, level) pairs so
// the flash, fog and reflections can shift brightness before quantising.
import type { AsciiGrid } from "@/components/ascii/engine/grid";
import type { AsciiScene, PointerInput } from "@/components/ascii/engine/scene";
import {
  SceneColors,
  bayer8,
  hud,
  hudRow,
  clamp,
  hash2,
  noise2,
  rng,
  smoothstep,
} from "./kit";
import type { SceneDef, SceneParams } from "./types";

// ---- palette: one ramp per colour family --------------------------------
const pal = new SceneColors();
const SKY = 0;
const BLD = 1;
const WARM = 2;
const COOL = 3;
const PINK = 4;
const CYAN = 5;
const AMBER = 6;
const RAIN = 7;
const ROAD = 8;
const BOLT = 9;
const RED = 10;
const NF = 11;
const NONE = 255;
const RAMPS: [readonly string[], number][] = [
  [
    [
      "#03040b",
      "#090b1f",
      "#141634",
      "#22194a",
      "#3a1f5c",
      "#5c2768",
      "#8e3c78",
      "#d890b8",
    ],
    12,
  ],
  [
    [
      "#05060c",
      "#0b0d1a",
      "#141729",
      "#1e2238",
      "#2b2f4a",
      "#3c4060",
      "#6b70a0",
      "#b0b4e0",
    ],
    10,
  ],
  [["#2a1a0c", "#6a4116", "#c98a2c", "#ffd27a", "#fff1c8"], 7],
  [["#0e1a33", "#2c5a9a", "#7ab8ff", "#d4ecff"], 4],
  [["#1e0618", "#5a0f45", "#c21f8a", "#ff4fd0", "#ffc8f2"], 7],
  [["#041a20", "#0c4a58", "#14a8c0", "#3ff2ff", "#d0fcff"], 7],
  [["#1c1006", "#5a3410", "#c27a1e", "#ffb347", "#fff0c8"], 7],
  [["#141a2c", "#2a3654", "#4a5a80", "#8a9cc8", "#dce6ff"], 7],
  [
    [
      "#040509",
      "#0a0b12",
      "#12141e",
      "#1c1f2c",
      "#2c3044",
      "#5a6080",
      "#a0a8d0",
    ],
    7,
  ],
  [["#9a8cff", "#e0dcff", "#ffffff"], 3],
  [["#3a0810", "#a01a2a", "#ff4050"], 3],
];
const HUD = pal.add("#545a7c");
const LUT = new Uint8Array(NF * 16);
const FN = new Uint8Array(NF);
RAMPS.forEach(([stops, n], f) => {
  const r = pal.ramp(stops, n);
  FN[f] = r.length;
  r.forEach((c, k) => (LUT[f * 16 + k] = c));
});
/** Palette index for a family at brightness 0..1. */
const col = (f: number, l: number) => {
  const n = FN[f]!;
  let k = (l * n) | 0;
  if (k < 0) k = 0;
  else if (k >= n) k = n - 1;
  return LUT[f * 16 + k]!;
};
// How much the lightning flash lifts each family (sky most, emitters least).
const FLASH = [0.75, 0.5, 0.08, 0.08, 0.08, 0.08, 0.08, 0.4, 0.4, 0, 0];
const EMIT = new Uint8Array(NF);
for (const f of [WARM, COOL, PINK, CYAN, AMBER, RED]) EMIT[f] = 1;

const c = (s: string) => s.charCodeAt(0);
const SP = 32;
const BLK = 0x2588; // █
const UPH = 0x2580; // ▀
const LOH = 0x2584; // ▄
const SH1 = 0x2591; // ░
const SH2 = 0x2592; // ▒

// ---- physics constants ----------------------------------------------------
const DT = 1 / 60;
const MAX_DROPS = 2200;
const DROPS_PER_CELL = 1400 / (132 * 40); // at rain = 1
const MAX_SPL = 600;
const MAX_BOLT = 400;
const MAX_WIN = 3000;
const MAX_LET = 40;
const G = 150; // rows/s² at the nearest depth (scaled by projection)
const VT = 64; // terminal speed, rows/s, nearest depth
const UMB = 6.5; // umbrella radius in column widths
const WAVE_C2 = 0.35; // (c·dt/dx)², stable below 0.8 with the 1:2 cell aspect
const WAVE_DAMP = 0.975;
const F_DECAY = Math.exp(-DT / 0.16); // flash afterglow
const S_DECAY = Math.exp(-DT / 0.45); // thunder rumble
const UP_A = 1 - Math.exp(-DT / 0.012); // neon ignition (fast)
const DN_A = 1 - Math.exp(-DT / 0.05); // neon decay (plasma lingers)

export class City {
  C = 0;
  R = 0;
  N = 0;
  st = 0; // curb row; road rows are st+1 .. R-1
  S = 0; // road rows
  t = 0;
  steps = 0;
  acc = 0;
  r: () => number;
  allowLightning = true;
  // static scene
  layer = new Int8Array(0); // -1 sky/road, 0 far, 1 mid, 2 near
  bChar = new Uint16Array(0);
  bFam = new Uint8Array(0);
  bLvl = new Float32Array(0);
  bBgF = new Uint8Array(0);
  bBgL = new Float32Array(0);
  cone = new Float32Array(0); // lamp light, static
  skyV = new Float32Array(0); // sky level per row
  halo = new Float32Array(0); // round glow around the lamp head
  strikes = 0;
  roof = new Int16Array(0); // per layer collision row (R = none)
  front = new Int16Array(0); // awnings + lamp head, for drops in front of facades
  puddle = new Float32Array(0);
  // per-frame composite
  cChar = new Uint16Array(0);
  cFam = new Uint8Array(0);
  cLvl = new Float32Array(0);
  cBgF = new Uint8Array(0);
  cBgL = new Float32Array(0);
  lFam = new Uint8Array(0);
  lAmt = new Float32Array(0);
  // road wave field
  h = new Float32Array(0);
  hp = new Float32Array(0);
  // drops
  dx = new Float32Array(MAX_DROPS);
  dy = new Float32Array(MAX_DROPS);
  dvx = new Float32Array(MAX_DROPS);
  dvy = new Float32Array(MAX_DROPS);
  dz = new Float32Array(MAX_DROPS);
  dOn = new Uint8Array(MAX_DROPS);
  active = 0;
  dHead = 0;
  // splashes
  sx = new Float32Array(MAX_SPL);
  sy = new Float32Array(MAX_SPL);
  svx = new Float32Array(MAX_SPL);
  svy = new Float32Array(MAX_SPL);
  sLife = new Float32Array(MAX_SPL);
  sFloor = new Float32Array(MAX_SPL);
  sLay = new Int8Array(MAX_SPL);
  sHead = 0;
  // windows
  wI = new Int32Array(MAX_WIN);
  wW = new Uint8Array(MAX_WIN);
  wLay = new Int8Array(MAX_WIN);
  wLit = new Uint8Array(MAX_WIN);
  wCool = new Uint8Array(MAX_WIN);
  wLvl = new Float32Array(MAX_WIN);
  wCh = new Uint16Array(MAX_WIN);
  nWin = 0;
  // neon letters and signs
  lx = new Int16Array(MAX_LET);
  ly = new Int16Array(MAX_LET);
  lch = new Uint16Array(MAX_LET);
  lfam = new Uint8Array(MAX_LET);
  isLet = new Uint8Array(0);
  lsign = new Uint8Array(MAX_LET);
  llvl = new Float32Array(MAX_LET);
  lbuzz = new Uint8Array(MAX_LET);
  nLet = 0;
  signMode = new Uint8Array(8); // 0 steady, 1 buzzing
  signTimer = new Float32Array(8);
  signWho = new Int16Array(8); // -1 whole sign, else letter index buzzing
  signDead = new Int16Array(8); // letter left dark after a failure
  signDeadT = new Float32Array(8);
  nSign = 0;
  // red aviation lights
  redI = new Int32Array(8);
  nRed = 0;
  // lamp
  lampX = 0;
  lampTop = 0;
  // lightning
  bx = new Int16Array(MAX_BOLT);
  by = new Int16Array(MAX_BOLT);
  bch = new Uint16Array(MAX_BOLT);
  bin = new Float32Array(MAX_BOLT);
  nBolt = 0;
  boltT = 0;
  restrikeT = 0;
  flash = 0;
  thunderT = 0;
  thunderAmp = 0;
  shake = 0;
  cooldown = 2;
  prevDown = false;
  gust = 1;

  constructor(seed: number) {
    this.r = rng(seed);
  }

  // ---- layout ------------------------------------------------------------
  layout(C: number, R: number) {
    const N = C * R;
    this.C = C;
    this.R = R;
    this.N = N;
    // the street sits high enough that its reflections clear the band's
    // feathered lower edge
    const st = R - Math.max(5, Math.round(R * 0.28));
    this.st = st;
    this.S = R - st - 1;
    this.layer = new Int8Array(N).fill(-1);
    this.bChar = new Uint16Array(N).fill(SP);
    this.bFam = new Uint8Array(N);
    this.bLvl = new Float32Array(N);
    this.bBgF = new Uint8Array(N).fill(NONE);
    this.bBgL = new Float32Array(N);
    this.cone = new Float32Array(N);
    this.halo = new Float32Array(N);
    this.isLet = new Uint8Array(N);
    this.cChar = new Uint16Array(N);
    this.cFam = new Uint8Array(N);
    this.cLvl = new Float32Array(N);
    this.cBgF = new Uint8Array(N);
    this.cBgL = new Float32Array(N);
    this.lFam = new Uint8Array(N);
    this.lAmt = new Float32Array(N);
    this.roof = new Int16Array(3 * C).fill(R);
    this.front = new Int16Array(C).fill(R);
    this.h = new Float32Array(C * this.S);
    this.hp = new Float32Array(C * this.S);
    this.puddle = new Float32Array(C * this.S);
    this.nWin = 0;
    this.nLet = 0;
    this.nSign = 0;
    this.nRed = 0;
    this.dOn.fill(0);
    this.active = 0;
    this.sLife.fill(0);
    this.nBolt = 0;
    this.boltT = 0;
    const lr = rng(4242); // the city itself never changes between runs

    // sky: indigo deepening upward, a magenta city glow on the horizon
    const skyV = (y: number) => 0.1 + 0.72 * Math.pow(Math.min(1, y / st), 1.1);
    this.skyV = new Float32Array(R);
    for (let y = 0; y < R; y += 1) this.skyV[y] = skyV(y);
    for (let y = 0; y < st; y += 1) {
      const v = skyV(y);
      for (let x = 0; x < C; x += 1) {
        const i = y * C + x;
        this.bBgF[i] = SKY;
        this.bBgL[i] = v;
        this.bFam[i] = SKY;
      }
    }

    // far towers: silhouettes in the glow, fogged toward their base
    let x = -1;
    while (x < C) {
      const w = 3 + Math.floor(lr() * 5);
      let top = Math.round(R * (0.2 + lr() * 0.18));
      const spire = lr() < 0.14 && x > 2 && x < C - 4;
      if (spire) top -= Math.round(R * 0.08);
      this.block(x, w, top, 0, 0.4 + lr() * 0.06);
      if (spire) {
        const ax = x + (w >> 1);
        for (let y = top - 3; y < top; y += 1)
          this.put(ax, y, c("|"), BLD, 0.55, 0);
        if (this.nRed < 8 && top - 4 >= 0)
          this.redI[this.nRed++] = (top - 4) * C + ax;
      }
      for (let yy = top + 1; yy < st - 1; yy += 2) {
        for (let xx = x + 1; xx < x + w - 1; xx += 1) {
          if (hash2(xx, yy, 11) < 0.3)
            this.addWin(xx, yy, 1, 0, hash2(xx, yy, 3) < 0.5 ? c(".") : c(":"));
        }
      }
      x += w + (lr() < 0.3 ? 1 : 0);
    }

    // mid blocks: slate, a lit roof edge, a regular grid of windows
    x = -2;
    while (x < C) {
      const w = 5 + Math.floor(lr() * 8);
      const top = Math.round(R * (0.33 + lr() * 0.16));
      this.block(x, w, top, 1, 0.24 + lr() * 0.1);
      for (let xx = Math.max(0, x); xx < Math.min(C, x + w); xx += 1)
        this.put(xx, top, UPH, BLD, 0.42 + 0.08 * hash2(xx, top, 2), 1);
      if (lr() < 0.45 && w > 6 && top >= 3) {
        // a rooftop mast or water tank
        const ax = x + 2 + Math.floor(lr() * (w - 4));
        if (lr() < 0.5) {
          this.put(ax, top - 1, c("|"), BLD, 0.45, 1);
          this.put(ax, top - 2, c("|"), BLD, 0.4, 1);
          if (this.nRed < 8 && ax >= 0 && ax < C)
            this.redI[this.nRed++] = (top - 3) * C + ax;
        } else {
          for (let k = 0; k < 3; k += 1) {
            this.put(ax + k, top - 1, BLK, BLD, 0.2, 1);
            this.put(ax + k, top - 2, LOH, BLD, 0.3, 1);
          }
        }
      }
      const odds = 0.35 + lr() * 0.35;
      for (let yy = top + 2; yy < st - 1; yy += 2) {
        for (let xx = x + 1; xx < x + w - 1; xx += 2) {
          const n = this.nWin;
          this.addWin(xx, yy, 1, 1, LOH);
          if (this.nWin > n && hash2(xx, yy, 21) >= odds) this.wLit[n] = 0;
        }
      }
      x += w + (lr() < 0.45 ? 1 + Math.floor(lr() * 3) : 0);
    }

    // near left: noodle shop under a striped awning, a water tank on the roof
    const lw = Math.max(12, Math.round(C * 0.2));
    const lTop = Math.round(R * 0.12);
    this.block(0, lw, lTop, 2, 0.12);
    const tx = lw - 9;
    if (lTop >= 3) {
      for (let k = 0; k < 4; k += 1) {
        this.put(tx + k, lTop - 3, LOH, BLD, 0.28, 2);
        this.put(tx + k, lTop - 2, BLK, BLD, 0.22, 2);
        this.roof[2 * C + tx + k] = lTop - 3;
      }
      this.put(tx, lTop - 1, c("/"), BLD, 0.3, 2);
      this.put(tx + 3, lTop - 1, c("\\"), BLD, 0.3, 2);
    }
    for (let yy = lTop + 2; yy < st - 6; yy += 2) {
      for (let xx = 2; xx + 1 < lw - 5; xx += 3) this.addWin(xx, yy, 2, 2, BLK);
    }
    // shopfront: warm interior, a striped awning above it
    this.interior(1, lw - 2, st - 3, [lw - 4], RED, 0.36);
    for (let xx = 0; xx < lw; xx += 1) {
      this.put(
        xx,
        st - 4,
        UPH,
        (xx >> 1) & 1 ? BLD : PINK,
        (xx >> 1) & 1 ? 0.2 : 0.3,
        2,
      );
      this.front[xx] = st - 4;
    }
    this.sign("NOODLES", lw - 3, lTop + 4, true, PINK);

    // near right: hotel with a vertical sign and a bar on the ground floor
    const rx = Math.round(C * 0.8);
    const rTop = Math.round(R * 0.2);
    this.block(rx, C - rx, rTop, 2, 0.1);
    for (let yy = rTop + 2; yy < st - 7; yy += 2) {
      for (let xx = rx + 5; xx + 1 < C - 1; xx += 3)
        this.addWin(xx, yy, 2, 2, BLK);
    }
    this.sign("HOTEL", rx + 2, rTop + 2, true, CYAN);
    const barX = rx + Math.max(4, ((C - rx) >> 1) - 1);
    this.sign("BAR", barX, st - 5, false, PINK);
    this.interior(rx + 3, C - 1, st - 3, [rx + 4, rx + 5], PINK, 0.3);

    // kiosk in the middle: low, bright, "OPEN"
    const k0 = Math.round(C * 0.43);
    const k1 = Math.round(C * 0.56);
    const kTop = st - 6;
    this.block(k0, k1 - k0, kTop, 2, 0.14);
    for (let xx = k0; xx < k1; xx += 1) this.put(xx, kTop, LOH, BLD, 0.3, 2);
    this.interior(k0 + 2, k1 - 2, st - 3, [], AMBER, 0.44);
    this.sign("OPEN", ((k0 + k1) >> 1) - 2, kTop + 2, false, AMBER);

    // streetlamp: pole, arm, a bulb whose cone lights the rain
    const lampX = Math.round(C * 0.69);
    const lampTop = st - Math.round(R * 0.36);
    this.lampX = lampX;
    this.lampTop = lampTop;
    for (let y = lampTop + 1; y < st; y += 1)
      this.put(lampX, y, 0x258c, ROAD, 0.9, 2);
    this.put(lampX, lampTop, c("."), ROAD, 0.72, 2);
    for (let xx = lampX - 6; xx < lampX; xx += 1) {
      this.put(xx, lampTop, LOH, ROAD, xx === lampX - 6 ? 0.55 : 0.8, 2);
    }
    for (let xx = lampX - 5; xx <= lampX - 2; xx += 1) {
      this.put(xx, lampTop + 1, UPH, AMBER, 0.95, 2);
      this.front[xx] = lampTop;
    }
    const hx = lampX - 3.5;
    const hy = lampTop + 1.5;
    for (let y = lampTop + 2; y < R; y += 1) {
      const dy = y - hy;
      for (let xx = 0; xx < C; xx += 1) {
        const dxp = Math.abs(xx + 0.5 - hx) * 0.5; // to row units
        const edge = 1 - smoothstep(0.45, 0.8, dxp / dy); // cone half-angle ~35°
        if (edge <= 0) continue;
        const fall = 1 / (1 + 0.012 * (dxp * dxp + dy * dy));
        this.cone[y * C + xx] = edge * fall;
      }
    }
    // a round glow right around the bulb
    for (
      let y = Math.max(0, lampTop - 3);
      y < Math.min(st, lampTop + 6);
      y += 1
    ) {
      for (
        let xx = Math.max(0, lampX - 12);
        xx < Math.min(C, lampX + 6);
        xx += 1
      ) {
        const d2 =
          (xx + 0.5 - hx) * (xx + 0.5 - hx) * 0.25 +
          (y + 0.5 - hy) * (y + 0.5 - hy);
        const g = 0.9 / (1 + d2 * 0.35);
        const i = y * C + xx;
        if (g > this.cone[i]!) this.cone[i] = g;
        this.halo[i] = g;
      }
    }

    // puddles: wide shallow blobs, squashed by perspective
    for (let j = 0; j < this.S; j += 1) {
      for (let xx = 0; xx < C; xx += 1) {
        const n =
          noise2(xx * 0.07, j * 0.45, 77) * 0.7 +
          noise2(xx * 0.2, j * 0.9, 78) * 0.3;
        this.puddle[j * C + xx] = smoothstep(0.45, 0.6, n);
      }
    }
  }

  private put(
    x: number,
    y: number,
    ch: number,
    f: number,
    l: number,
    lay: number,
  ) {
    if (x < 0 || y < 0 || x >= this.C || y >= this.st) return;
    const i = y * this.C + x;
    this.bChar[i] = ch;
    this.bFam[i] = f;
    this.bLvl[i] = l;
    this.layer[i] = lay;
  }

  /** A lit ground floor: lanterns, diners in silhouette, a counter. */
  private interior(
    x0: number,
    x1: number,
    y0: number,
    doors: number[],
    lamp: number,
    lvl: number,
  ) {
    const { C, st } = this;
    for (let yy = y0; yy < st; yy += 1) {
      const row = yy - y0;
      for (let xx = Math.max(0, x0); xx < Math.min(C, x1); xx += 1) {
        const i = yy * C + xx;
        const door = doors.includes(xx);
        const q = hash2(xx, 7, 91 + x0);
        let ch = SP;
        let f = BLD;
        let l = 0.05;
        if (door) ch = BLK;
        else if (row === 0 && (xx - x0) % 5 === 2) {
          ch = c("o");
          f = lamp;
          l = 0.85;
        } else if ((xx - x0) % 9 === 0 && row < 2)
          ch = 0x2502; // │ mullion
        else if (q < 0.24 && row === 1)
          ch = LOH; // a head
        else if (q < 0.24 && row === 2)
          ch = BLK; // shoulders
        else if (row === 2) ch = UPH; // the counter
        this.put(xx, yy, ch, f, l, 2);
        this.bBgF[i] = WARM;
        // brightest under the lanterns, dimmer toward the counter
        this.bBgL[i] = lvl - 0.07 * row + 0.05 * hash2(xx, yy, 5);
      }
    }
  }

  /** A building slab from `top` down to the curb, fogged by depth. */
  private block(x0: number, w: number, top: number, lay: number, lvl: number) {
    const { C, st } = this;
    for (let x = Math.max(0, x0); x < Math.min(C, x0 + w); x += 1) {
      const ri = lay * C + x;
      if (top < this.roof[ri]!) this.roof[ri] = top;
      for (let y = Math.max(0, top); y < st; y += 1) {
        const i = y * C + x;
        // ground fog thickens toward the street on the far layers
        const fz = smoothstep(top - 2, st + 2, y);
        this.layer[i] = lay;
        this.bChar[i] = SP;
        this.bFam[i] = BLD;
        this.bLvl[i] = 0;
        if (lay === 0) {
          // haze: a shade darker than the sky behind, melting into it below
          const sv = this.skyV[y]!;
          this.bBgF[i] = SKY;
          this.bBgL[i] = sv * (0.62 + 0.1 * lvl) + sv * 0.3 * fz * fz;
        } else {
          this.bBgF[i] = BLD;
          this.bBgL[i] = lvl + (lay === 1 ? 0.16 * fz * fz : 0);
        }
      }
    }
  }

  private addWin(x: number, y: number, w: number, lay: number, ch: number) {
    if (
      this.nWin >= MAX_WIN ||
      x < 0 ||
      x + w > this.C ||
      y < 0 ||
      y >= this.st
    )
      return;
    const k = this.nWin++;
    this.wI[k] = y * this.C + x;
    this.wW[k] = w;
    this.wLay[k] = lay;
    this.wCh[k] = ch;
    this.wLit[k] = hash2(x, y, 31 + lay) < (lay === 0 ? 0.75 : 0.5) ? 1 : 0;
    this.wCool[k] = hash2(x, y, 41) < 0.12 ? 1 : 0;
    this.wLvl[k] = 0.35 + 0.45 * hash2(x, y, 51);
    if (lay === 2) {
      // blinds: some near windows only half lit
      const b = hash2(x, y, 61);
      this.wCh[k] = b < 0.2 ? LOH : b < 0.3 ? UPH : ch;
    }
  }

  private sign(
    text: string,
    x: number,
    y: number,
    vertical: boolean,
    fam: number,
  ) {
    if (this.nSign >= 8) return;
    const s = this.nSign++;
    for (let k = 0; k < text.length; k += 1) {
      const xx = vertical ? x : x + k;
      const yy = vertical ? y + k : y;
      if (
        xx < 0 ||
        xx >= this.C ||
        yy < 0 ||
        yy >= this.st ||
        this.nLet >= MAX_LET
      )
        continue;
      const l = this.nLet++;
      this.lx[l] = xx;
      this.ly[l] = yy;
      this.lch[l] = text.charCodeAt(k);
      this.lfam[l] = fam;
      this.lsign[l] = s;
      this.llvl[l] = 1;
      this.lbuzz[l] = 1;
      // dark backing panel around the tube
      const i = yy * this.C + xx;
      this.isLet[i] = 1;
      this.bBgL[i] = 0.02;
      this.bBgF[i] = BLD;
    }
    this.signMode[s] = 0;
    this.signTimer[s] = 3 + this.r() * 14;
    this.signWho[s] = -1;
    this.signDead[s] = -1;
    this.signDeadT[s] = 0;
  }

  // ---- simulation --------------------------------------------------------
  /** Fill the sky with drops at random heights (no empty first second). */
  prefill(p: SceneParams) {
    const target = this.target(p);
    for (let k = 0; k < target; k += 1) this.spawnDrop(p, false);
  }

  private spawnDrop(p: SceneParams, top: boolean) {
    if (this.active >= MAX_DROPS) return;
    let k = this.dHead;
    while (this.dOn[k]) k = (k + 1) % MAX_DROPS; // a free slot exists
    this.dHead = (k + 1) % MAX_DROPS;
    const r = this.r;
    const z = r();
    const s = 0.35 + 0.65 * z;
    const w = this.windAt(p) * s;
    // start upwind so the slanted rain still covers the whole frame
    const drift = (w * this.R) / (VT * s);
    const lo = Math.min(0, -drift) - 2;
    const hi = this.C + Math.max(0, -drift) + 2;
    this.dx[k] = lo + r() * (hi - lo);
    this.dy[k] = top ? -1 - r() * 6 : -2 + r() * (this.R + 2);
    this.dvx[k] = w;
    this.dvy[k] = VT * s * (0.8 + 0.2 * r());
    this.dz[k] = z;
    this.dOn[k] = 1;
    this.active += 1;
  }

  private target(p: SceneParams) {
    return Math.min(
      MAX_DROPS,
      Math.round(clamp(p.rain ?? 0.6) * DROPS_PER_CELL * this.C * this.R),
    );
  }

  private windAt(p: SceneParams) {
    return clamp(p.wind ?? 0, -1, 1) * 40 * this.gust;
  }

  /** First surface a drop at column x and depth z would hit. */
  private hitRow(x: number, z: number) {
    const ground = this.st + 1 + Math.round(z * (this.S - 1));
    let surf: number;
    if (z < 0.33) surf = this.roof[x]!;
    else if (z < 0.66) surf = this.roof[this.C + x]!;
    else if (z < 0.8) surf = this.roof[2 * this.C + x]!;
    else surf = this.front[x]!;
    return surf < ground ? surf : ground;
  }

  private splash(
    x: number,
    y: number,
    vx: number,
    vy: number,
    life: number,
    floor: number,
    lay: number,
  ) {
    const k = this.sHead;
    this.sHead = (k + 1) % MAX_SPL;
    this.sx[k] = x;
    this.sy[k] = y;
    this.svx[k] = vx;
    this.svy[k] = vy;
    this.sLife[k] = life;
    this.sFloor[k] = floor;
    this.sLay[k] = lay;
  }

  private ripple(x: number, y: number, a: number) {
    const j = Math.floor(y) - this.st - 1;
    const xi = Math.floor(x);
    if (j < 0 || j >= this.S || xi < 0 || xi >= this.C) return;
    const i = j * this.C + xi;
    this.h[i] = clamp(this.h[i]! - a, -3, 3);
  }

  strike(x0: number) {
    const r = this.r;
    const { C, R } = this;
    this.nBolt = 0;
    const endY = Math.round(R * (0.36 + r() * 0.18));
    const forks: number[] = [];
    let x = Math.round(clamp(x0, 2, C - 3));
    for (let y = 0; y < endY && this.nBolt < MAX_BOLT; y += 1) {
      const q = r();
      const dx = q < 0.33 ? -1 : q > 0.67 ? 1 : 0;
      this.addBolt(x, y, dx, 1);
      if (dx !== 0 && r() < 0.3) {
        // a sideways jag: lightning steps, it doesn't just drift
        this.addBolt(x + dx, y, dx, 1);
        x += dx;
      }
      x += dx;
      if (r() < 0.12 && forks.length < 18)
        forks.push(x, y + 1, r() < 0.5 ? -1 : 1);
    }
    for (let f = 0; f < forks.length; f += 3) {
      let fx = forks[f]!;
      const dir = forks[f + 2]!;
      const len = 3 + Math.floor(r() * 8);
      for (
        let y = forks[f + 1]!;
        y < forks[f + 1]! + len && this.nBolt < MAX_BOLT;
        y += 1
      ) {
        const dx = r() < 0.6 ? dir : r() < 0.5 ? 0 : -dir;
        this.addBolt(fx, y, dx, 0.45);
        fx += dx;
      }
    }
    this.flash = 1;
    this.strikes += 1;
    this.boltT = 0.1;
    this.restrikeT = r() < 0.6 ? 0.13 + r() * 0.12 : 0;
    this.thunderT = 0.45 + r() * 1.3;
    this.thunderAmp = 1.7 - this.thunderT * 0.5;
    this.cooldown = 1.4;
  }

  private addBolt(x: number, y: number, dx: number, inten: number) {
    if (this.nBolt >= MAX_BOLT) return;
    const k = this.nBolt++;
    this.bx[k] = x;
    this.by[k] = y;
    this.bch[k] = dx < 0 ? c("/") : dx > 0 ? c("\\") : c("|");
    this.bin[k] = inten;
  }

  step(p: SceneParams, ptr: PointerInput | null) {
    const r = this.r;
    const dt = DT;
    this.t += dt;
    this.steps += 1;
    const { C, st, S } = this;
    this.gust = 1 + 0.45 * (noise2(this.t * 0.3, 0.5, 9) * 2 - 1);
    const W = this.windAt(p);

    // keep the pool at the requested intensity
    const target = this.target(p);
    for (let k = 0; k < 40 && this.active < target; k += 1)
      this.spawnDrop(p, true);

    const um = ptr !== null && ptr.active;
    const px = ptr?.x ?? 0;
    const py = ptr?.y ?? 0;

    // drops: gravity + linear drag toward (wind, terminal speed)
    for (let k = 0; k < MAX_DROPS; k += 1) {
      if (!this.dOn[k]) continue;
      const z = this.dz[k]!;
      const s = 0.35 + 0.65 * z;
      const vt = VT * s;
      const g = G * s;
      const kd = g / vt;
      let vx = this.dvx[k]!;
      let vy = this.dvy[k]!;
      vx += -kd * (vx - W * s) * dt;
      vy += (g - kd * vy) * dt;
      const x = this.dx[k]! + vx * dt;
      const y = this.dy[k]! + vy * dt;
      this.dvx[k] = vx;
      this.dvy[k] = vy;
      this.dx[k] = x;
      this.dy[k] = y;
      const lay = z < 0.33 ? 0 : z < 0.66 ? 1 : 2;
      // invisible umbrella: the upper half-disc around the pointer
      if (um) {
        const ux = x - px;
        const uy = (y - py) * 2;
        const d2 = ux * ux + uy * uy;
        if (d2 < UMB * UMB && uy < 0.3 * UMB) {
          const d = Math.sqrt(d2) || 1;
          const nx = ux / d;
          const ny = uy / d;
          const hx = px + nx * UMB;
          const hy = py + (ny * UMB) / 2;
          let vpx = vx;
          let vpy = vy * 2;
          const dot = vpx * nx + vpy * ny;
          if (dot < 0) {
            vpx -= 1.4 * dot * nx; // restitution 0.4
            vpy -= 1.4 * dot * ny;
          }
          const n = 2 + Math.floor(r() * 3);
          const floor = this.hitRow(clamp(Math.floor(hx), 0, C - 1), z);
          for (let q = 0; q < n; q += 1) {
            this.splash(
              hx,
              hy,
              vpx * 0.3 + (r() - 0.5) * 16,
              vpy * 0.15 - 4 - r() * 8,
              0.25 + r() * 0.3,
              floor,
              2,
            );
          }
          this.dOn[k] = 0;
          this.active -= 1;
          continue;
        }
      }
      if (x < -30 || x > C + 30 || y > this.R + 2) {
        this.dOn[k] = 0;
        this.active -= 1;
        continue;
      }
      const xi = Math.floor(x);
      if (xi < 0 || xi >= C) continue;
      const hit = this.hitRow(xi, z);
      if (y >= hit) {
        // impact: a few droplets thrown up and out, a ripple if it's the road
        const yh = hit - 0.05;
        if (hit > st) this.ripple(x, hit, 0.2 + 0.6 * z * z);
        const n = lay === 0 ? (r() < 0.3 ? 1 : 0) : 2 + Math.floor(r() * 3);
        for (let q = 0; q < n; q += 1) {
          this.splash(
            x,
            yh,
            (r() - 0.5) * 26 * s + vx * 0.15,
            -(7 + r() * 20) * s,
            0.15 + r() * 0.25,
            hit + 0.3,
            lay,
          );
        }
        this.dOn[k] = 0;
        this.active -= 1;
      }
    }

    // splash droplets: plain ballistic arcs
    for (let k = 0; k < MAX_SPL; k += 1) {
      if (this.sLife[k]! <= 0) continue;
      this.svy[k] = this.svy[k]! + G * dt;
      this.sx[k] = this.sx[k]! + this.svx[k]! * dt;
      this.sy[k] = this.sy[k]! + this.svy[k]! * dt;
      this.sLife[k] = this.sLife[k]! - dt;
      if (this.sy[k]! > this.sFloor[k]!) {
        if (this.sFloor[k]! > st)
          this.ripple(this.sx[k]!, this.sFloor[k]!, 0.12);
        this.sLife[k] = 0;
      }
    }

    // road: damped 2D wave equation at 30 Hz, rows weighted for the 1:2 aspect
    if ((this.steps & 1) === 0 && S > 0) {
      const { h, hp } = this;
      for (let j = 0; j < S; j += 1) {
        const ju = j > 0 ? j - 1 : j;
        const jd = j < S - 1 ? j + 1 : j;
        for (let x = 0; x < C; x += 1) {
          const i = j * C + x;
          const hc = h[i]!;
          const lap =
            h[j * C + (x > 0 ? x - 1 : x)]! +
            h[j * C + (x < C - 1 ? x + 1 : x)]! -
            2 * hc +
            0.25 * (h[ju * C + x]! + h[jd * C + x]! - 2 * hc);
          hp[i] = (2 * hc - hp[i]! + WAVE_C2 * lap) * WAVE_DAMP;
        }
      }
      this.h = hp;
      this.hp = h;
    }

    // neon: steady hum, then now and then a buzzing failure
    for (let s = 0; s < this.nSign; s += 1) {
      this.signTimer[s] = this.signTimer[s]! - dt;
      if (this.signDead[s]! >= 0) {
        this.signDeadT[s] = this.signDeadT[s]! - dt;
        if (this.signDeadT[s]! <= 0) {
          this.signDead[s] = -1;
          this.signMode[s] = 1; // comes back stuttering
          this.signTimer[s] = 0.3 + r() * 0.4;
        }
      }
      if (this.signTimer[s]! <= 0) {
        if (this.signMode[s] === 0) {
          this.signMode[s] = 1;
          this.signTimer[s] = 0.4 + r() * 2.2;
          this.signWho[s] = -1;
          if (r() < 0.55) {
            // pick one letter of this sign to fail
            let first = -1;
            let count = 0;
            for (let l = 0; l < this.nLet; l += 1) {
              if (this.lsign[l] === s) {
                if (first < 0) first = l;
                count += 1;
              }
            }
            if (count > 0) this.signWho[s] = first + Math.floor(r() * count);
          }
        } else {
          this.signMode[s] = 0;
          this.signTimer[s] = 5 + r() * 16;
          if (this.signWho[s]! >= 0 && this.signDead[s]! < 0 && r() < 0.4) {
            this.signDead[s] = this.signWho[s]!;
            this.signDeadT[s] = 2 + r() * 5;
          }
        }
      }
    }
    for (let l = 0; l < this.nLet; l += 1) {
      const s = this.lsign[l]!;
      let on = 1;
      if (this.signDead[s] === l) on = 0;
      else if (
        this.signMode[s] === 1 &&
        (this.signWho[s] === -1 || this.signWho[s] === l)
      ) {
        // chattering arc: random on/off with short dwell times
        if (r() < 0.2) this.lbuzz[l] = this.lbuzz[l] ? 0 : 1;
        on = this.lbuzz[l] ? (r() < 0.2 ? 0.45 : 1) : 0;
      } else this.lbuzz[l] = 1;
      if (on > 0) on *= 0.93 + 0.07 * r(); // mains hum
      const v = this.llvl[l]!;
      this.llvl[l] = v + (on - v) * (on > v ? UP_A : DN_A);
    }

    // windows: someone, somewhere, flips a light
    if (r() < 0.6 * dt && this.nWin > 0) {
      const k = Math.floor(r() * this.nWin);
      this.wLit[k] = this.wLit[k] ? 0 : 1;
    }

    // lightning: flash afterglow, restrike, thunder after the light
    if (this.boltT > 0) this.boltT -= dt;
    if (this.restrikeT > 0) {
      this.restrikeT -= dt;
      if (this.restrikeT <= 0) {
        this.boltT = 0.06;
        this.flash = Math.max(this.flash, 0.75);
      }
    }
    this.flash *= F_DECAY;
    if (this.thunderT > 0) {
      this.thunderT -= dt;
      if (this.thunderT <= 0) this.shake = this.thunderAmp;
    }
    this.shake *= S_DECAY;
    this.cooldown -= dt;
    const down = ptr !== null && ptr.active && ptr.down === true;
    if (down && !this.prevDown && this.cooldown < 1.1) this.strike(ptr.x);
    this.prevDown = down;
    const rate = clamp(p.lightning ?? 3, 0, 30) / 60;
    if (this.allowLightning && this.cooldown <= 0 && r() < rate * dt)
      this.strike(C * (0.1 + 0.8 * r()));
  }

  // ---- drawing -----------------------------------------------------------
  render(grid: AsciiGrid, p: SceneParams) {
    const { C, R, st, S, t } = this;
    const { cChar, cFam, cLvl, cBgF, cBgL, lFam, lAmt, layer } = this;
    cChar.set(this.bChar);
    cFam.set(this.bFam);
    cLvl.set(this.bLvl);
    cBgF.set(this.bBgF);
    cBgL.set(this.bBgL);
    const neon = clamp(p.neon ?? 0.9, 0, 2);
    const wind = clamp(p.wind ?? 0, -1, 1);

    // clouds drifting with the wind; fog banks rolling through the far blocks
    const drift = t * (0.6 + 2.5 * wind);
    for (let y = 0; y < st; y += 1) {
      const fy = y / st;
      for (let x = 0; x < C; x += 1) {
        const i = y * C + x;
        const lay = layer[i]!;
        if (lay === -1) {
          const n =
            noise2((x - drift) * 0.035, y * 0.2, 5) * 0.7 +
            noise2((x - drift * 1.6) * 0.1, y * 0.45, 6) * 0.3;
          // cloud bellies lit from below by the city, ordered-dithered
          const cd = smoothstep(0.42, 0.78, n);
          const cl = cd * (0.08 + 0.12 * (1 - fy));
          cBgL[i] = cBgL[i]! + cl + (bayer8(x, y) - 0.5) * 0.06;
          if (cd > 0.25) {
            // the cloud's texture, brighter where it is thicker
            cChar[i] = cd > 0.75 ? c(":") : cd > 0.5 ? c(".") : c("`");
            cFam[i] = SKY;
            cLvl[i] = cBgL[i]! + 0.12 + 0.1 * cd;
          }
        } else if (lay < 2) {
          const n = noise2((x - drift * 0.7) * 0.06, y * 0.25 + t * 0.05, 8);
          cBgL[i] = cBgL[i]! + (lay === 0 ? 0.1 : 0.06) * (n - 0.4);
        }
      }
    }

    // red aviation lights blink on the spires
    const blink = t % 1.6 < 0.18;
    for (let k = 0; k < this.nRed; k += 1) {
      const i = this.redI[k]!;
      cChar[i] = c("*");
      cFam[i] = RED;
      cLvl[i] = blink ? 0.95 : 0.2;
    }

    // windows; TVs flicker blue
    for (let k = 0; k < this.nWin; k += 1) {
      const i0 = this.wI[k]!;
      const lay = this.wLay[k]!;
      if (!this.wLit[k]) {
        if (lay > 0)
          for (let q = 0; q < this.wW[k]!; q += 1) {
            cChar[i0 + q] = lay === 2 ? SH1 : this.wCh[k]!;
            cFam[i0 + q] = BLD;
            cLvl[i0 + q] = lay === 2 ? 0.3 : 0.48;
          }
        continue;
      }
      const cool = this.wCool[k]!;
      let l = this.wLvl[k]! * (lay === 0 ? 0.55 : lay === 1 ? 0.75 : 1);
      if (cool) l *= 0.6 + 0.5 * noise2(t * 7, k, 3);
      for (let q = 0; q < this.wW[k]!; q += 1) {
        const i = i0 + q;
        cChar[i] = this.wCh[k]!;
        cFam[i] = cool ? COOL : WARM;
        cLvl[i] = lay === 2 && q === 1 ? l * 0.8 : l;
      }
    }

    // light map: the lamp cone plus a halo around every lit tube
    lAmt.set(this.cone);
    lFam.fill(AMBER);
    const rx = 1 + Math.round(3 * neon);
    const ry = Math.max(1, Math.round(rx * 0.5));
    for (let l = 0; l < this.nLet; l += 1) {
      const v = this.llvl[l]!;
      const x0 = this.lx[l]!;
      const y0 = this.ly[l]!;
      const f = this.lfam[l]!;
      const i0 = y0 * C + x0;
      cChar[i0] = this.lch[l]!;
      cFam[i0] = f;
      cLvl[i0] = 0.2 + v * (0.5 + 0.22 * neon); // unlit glass still shows faintly
      if (v < 0.05 || neon <= 0) continue;
      for (let dy = -ry; dy <= ry; dy += 1) {
        const y = y0 + dy;
        if (y < 0 || y >= R) continue;
        for (let dx = -rx; dx <= rx; dx += 1) {
          const x = x0 + dx;
          if (x < 0 || x >= C) continue;
          const d = Math.sqrt(dx * dx + 4 * dy * dy) / (rx + 1);
          if (d >= 1) continue;
          const a = v * neon * 0.7 * (1 - d) * (1 - d);
          const i = y * C + x;
          if (a > lAmt[i]!) {
            lAmt[i] = a;
            lFam[i] = f;
          }
        }
      }
    }
    // neon halo tints walls and air; the lamp throws a sparse dotted cone
    for (let y = 0; y < st; y += 1) {
      for (let x = 0; x < C; x += 1) {
        const i = y * C + x;
        const a = lAmt[i]!;
        if (a < 0.04) continue;
        const f = lFam[i]!;
        if (f !== AMBER) {
          if (a < 0.1) continue;
          if (cChar[i] === SP || cFam[i] === SKY || cFam[i] === BLD) {
            cBgF[i] = f;
            cBgL[i] = Math.min(0.36, a * 0.6);
          }
        } else if (layer[i]! < 2 || cFam[i] === BLD) {
          // warm haze in the cone, lifted over whatever is behind it
          const g = this.halo[i]!;
          if (g > 0.14 && !this.isLet[i]) {
            // a soft dithered glow around the bulb, solid only up close
            if (g > 0.5 && cBgF[i] !== NONE) {
              cBgF[i] = AMBER;
              cBgL[i] = 0.18;
            }
            if (cChar[i] === SP || cFam[i] === BLD || cFam[i] === SKY) {
              cChar[i] = g > 0.45 ? SH2 : SH1;
              cFam[i] = AMBER;
              cLvl[i] = 0.18 + g * 0.45;
              continue;
            }
          }
          if (a * 0.35 > bayer8(x * 3, y * 5) && cChar[i] === SP) {
            cChar[i] = c(".");
            cFam[i] = AMBER;
            cLvl[i] = 0.2 + a * 0.4;
          }
        }
      }
    }

    // curb
    for (let x = 0; x < C; x += 1) {
      const i = st * C + x;
      cChar[i] = UPH;
      cFam[i] = ROAD;
      cLvl[i] = 0.62 + 0.3 * lAmt[i]!;
      cBgF[i] = ROAD;
      cBgL[i] = 0.3;
    }

    // road: mirrored, ripple-bent reflections. Puddles mirror the street
    // above (sky glow, walls, neon) as colour; wet asphalt smears the lights
    // into vertical streaks; the lamp pools amber on both.
    const { h, puddle } = this;
    for (let j = 0; j < S; j += 1) {
      const y = st + 1 + j;
      const fr = 1.05 - 0.45 * (j / Math.max(1, S - 1)); // grazing rows reflect more
      const sheen = 0.2 - 0.1 * (j / Math.max(1, S - 1));
      for (let x = 0; x < C; x += 1) {
        const i = y * C + x;
        const wi = j * C + x;
        const gx =
          h[j * C + (x < C - 1 ? x + 1 : x)]! - h[j * C + (x > 0 ? x - 1 : x)]!;
        const gy =
          (j < S - 1 ? h[wi + C]! : h[wi]!) - (j > 0 ? h[wi - C]! : h[wi]!);
        const pd = puddle[wi]!;
        const wet = pd > 0.5;
        const m = Math.abs(gx) + Math.abs(gy);
        let sy = st - 1 - Math.round(j * 1.15 + gy * 2);
        if (!wet) sy -= Math.floor(hash2(x, y, 13) * 3); // rough asphalt smears vertically
        if (sy < 0) sy = 0;
        let sxp = x + Math.round(gx * (2 + 3 * pd));
        sxp = sxp < 0 ? 0 : sxp >= C ? C - 1 : sxp;
        const si = sy * C + sxp;
        const rs = (0.32 + 0.45 * pd) * fr;
        const sf = cFam[si]!;
        const lamp = lAmt[i]!;
        const sbf = cBgF[si]!;
        // background: puddles mirror the colour above, asphalt keeps a sheen
        if (wet && sbf !== NONE) {
          cBgF[i] = sbf;
          cBgL[i] = cBgL[si]! * (0.55 + 0.25 * fr) - 0.02 * m;
        } else {
          cBgF[i] = ROAD;
          cBgL[i] = sheen;
        }
        if (lamp > 0.4 && wet) {
          cBgF[i] = AMBER;
          cBgL[i] = 0.15;
        }
        const sl = cLvl[si]! * rs;
        if (EMIT[sf] && sl > (wet ? 0.07 : 0.14) && cChar[si] !== SP) {
          cChar[i] = wet
            ? m < 0.15
              ? c("=")
              : m < 0.5
                ? c("~")
                : c("-")
            : c(m < 0.3 ? (hash2(x, y, 3) < 0.5 ? "|" : ":") : "!");
          cFam[i] = sf;
          cLvl[i] = sl * (1 + Math.min(0.6, m));
          if (wet) {
            cBgF[i] = sf;
            cBgL[i] = Math.min(0.3, sl * 0.35);
          }
        } else if (EMIT[sbf] && cBgL[si]! * rs > 0.1) {
          cChar[i] = wet
            ? c(m < 0.3 ? "=" : "~")
            : c(hash2(x, y, 3) < 0.6 ? "|" : ":");
          cFam[i] = sbf;
          cLvl[i] = cBgL[si]! * rs * 1.7;
        } else if (lamp > 0.12) {
          cChar[i] = wet
            ? m < 0.3
              ? c("-")
              : c("~")
            : c(hash2(x, y, 19) < 0.5 ? "." : ",");
          cFam[i] = AMBER;
          cLvl[i] = lamp * (0.35 + 0.4 * pd) + 0.3 * m;
        } else if (m > 0.8) {
          cChar[i] = c(m > 1.4 ? "~" : "-");
          cFam[i] = RAIN;
          cLvl[i] = 0.1 + 0.2 * m;
        } else {
          const q = hash2(x, y, 23);
          cChar[i] = wet ? SP : q < 0.1 ? c(".") : q < 0.14 ? c(",") : SP;
          cFam[i] = ROAD;
          cLvl[i] = 0.5;
        }
      }
    }

    // rain streaks, occluded by nearer buildings, tinted by nearby light
    for (let k = 0; k < MAX_DROPS; k += 1) {
      if (!this.dOn[k]) continue;
      const z = this.dz[k]!;
      const lay = z < 0.33 ? 0 : z < 0.66 ? 1 : 2;
      const vx = this.dvx[k]!;
      const vy = this.dvy[k]!;
      const slope = vy > 1 ? vx / vy : 0; // columns per row
      const ch =
        lay === 0
          ? c(Math.abs(slope) < 0.3 ? "'" : slope > 0 ? "`" : ",")
          : Math.abs(slope) < 0.22
            ? c("|")
            : slope > 0
              ? c("\\")
              : c("/");
      const len =
        lay === 0 ? 1 : Math.max(1, Math.round(vy * (0.02 + 0.025 * z)));
      const base = 0.25 + 0.55 * z;
      for (let q = 0; q < len; q += 1) {
        const y = Math.floor(this.dy[k]! - q);
        const x = Math.floor(this.dx[k]! - slope * q);
        if (y < 0 || y >= R || x < 0 || x >= C) continue;
        const i = y * C + x;
        if (layer[i]! > lay || this.isLet[i]) continue;
        const fade = q === 0 ? 1 : 0.75;
        const a = lAmt[i]!;
        cChar[i] = ch;
        if (a > 0.07) {
          cFam[i] = lFam[i]!;
          cLvl[i] = (0.25 + a * 1.3 + 0.2 * z) * fade;
        } else {
          cFam[i] = RAIN;
          cLvl[i] = base * fade;
        }
      }
    }
    for (let k = 0; k < MAX_SPL; k += 1) {
      if (this.sLife[k]! <= 0) continue;
      const x = Math.floor(this.sx[k]!);
      const y = Math.floor(this.sy[k]!);
      if (y < 0 || y >= R || x < 0 || x >= C) continue;
      const i = y * C + x;
      if (layer[i]! > this.sLay[k]! || this.isLet[i]) continue;
      cChar[i] = this.svy[k]! < -4 ? c("'") : c(".");
      const a = lAmt[i]!;
      if (a > 0.07) {
        cFam[i] = lFam[i]!;
        cLvl[i] = 0.35 + a * 1.2;
      } else {
        cFam[i] = RAIN;
        cLvl[i] = 0.45 + 0.3 * (this.sLay[k]! / 2);
      }
    }

    // the bolt lives behind the whole city
    if (this.boltT > 0) {
      for (let k = 0; k < this.nBolt; k += 1) {
        const x = this.bx[k]!;
        const y = this.by[k]!;
        if (x < 0 || x >= C || y < 0 || y >= st) continue;
        const i = y * C + x;
        if (layer[i] !== -1) continue;
        cChar[i] = this.bch[k]!;
        cFam[i] = BOLT;
        if (this.bin[k]! > 0.6) {
          // hot core: white stroke on a violet glow
          cLvl[i] = 0.99;
          cBgF[i] = BOLT;
          cBgL[i] = 0;
        } else cLvl[i] = 0.5;
      }
    }

    // output: flash lifts every family, thunder shakes the frame
    const fl = this.flash;
    const sh = this.shake;
    const ox = sh > 0.25 ? Math.round(sh * Math.sin(t * 53)) : 0;
    const oy = sh > 0.5 ? Math.round(0.6 * sh * Math.sin(t * 37 + 1)) : 0;
    for (let y = 0; y < R; y += 1) {
      let syy = y - oy;
      syy = syy < 0 ? 0 : syy >= R ? R - 1 : syy;
      for (let x = 0; x < C; x += 1) {
        let sxx = x - ox;
        sxx = sxx < 0 ? 0 : sxx >= C ? C - 1 : sxx;
        const s = syy * C + sxx;
        const f = cFam[s]!;
        const bf = cBgF[s]!;
        const bg = bf === NONE ? 0 : col(bf, cBgL[s]! + fl * FLASH[bf]!);
        const ch = cChar[s]!;
        const fg =
          ch === SP ? bg || LUT[0]! : col(f, cLvl[s]! + fl * FLASH[f]!);
        grid.setCode(y * C + x, ch, fg, bg);
      }
    }
    const mmh = Math.round(clamp(p.rain ?? 0.6) * 22 * this.gust);
    hud(grid, hudRow(R), `mm/h ${mmh}  strikes ${this.strikes}`, HUD);
  }

  /** True when every float in the sim is finite (tests). */
  finite(): boolean {
    for (const a of [
      this.dx,
      this.dy,
      this.dvx,
      this.dvy,
      this.sx,
      this.sy,
      this.svx,
      this.svy,
      this.h,
      this.hp,
      this.llvl,
    ]) {
      for (let i = 0; i < a.length; i += 1)
        if (!Number.isFinite(a[i]!)) return false;
    }
    return (
      Number.isFinite(this.flash) &&
      Number.isFinite(this.shake) &&
      Number.isFinite(this.gust)
    );
  }
}

const rainCity: SceneDef = {
  id: "rain",
  title: "Rain city",
  caption:
    "A rainy city street at night: fogged towers and lit windows behind flickering neon signs, a streetlamp's cone catching the rain, and puddles on the road mirroring it all, with lightning now and then.",
  physics: [
    "Rain: gravity with linear drag toward terminal speed and a gusting wind, three depth layers",
    "Impacts throw 1–4 ballistic droplets; the road runs a damped 2D wave equation (c² 0.35, damping 0.975)",
    "Puddles mirror the street above, displaced by the ripple slopes",
    "Lightning: forking random walk, exponential flash (τ 0.16 s), thunder shake after a 0.5–1.8 s delay",
  ],
  hint: "hover to hold an umbrella, press for lightning",
  colors: pal.colors,
  params: [
    { key: "rain", label: "rain", min: 0, max: 1, step: 0.01, value: 0.55 },
    { key: "wind", label: "wind", min: -1, max: 1, step: 0.01, value: 0.3 },
    {
      key: "lightning",
      label: "lightning /min",
      min: 0,
      max: 12,
      step: 0.5,
      value: 3,
    },
    {
      key: "neon",
      label: "neon glow",
      min: 0,
      max: 1.5,
      step: 0.05,
      value: 0.9,
    },
  ],
  fps: 30,
  create(params: SceneParams): AsciiScene {
    let city = new City(1);
    const ensure = (grid: AsciiGrid) => {
      if (city.C !== grid.cols || city.R !== grid.rows) {
        city = new City(1);
        city.layout(grid.cols, grid.rows);
        city.prefill(params);
      }
    };
    return {
      init(grid) {
        city = new City(1);
        city.layout(grid.cols, grid.rows);
        city.prefill(params);
      },
      update(grid, _timeMs, dtMs, pointer) {
        ensure(grid);
        city.acc += Math.min(Math.max(dtMs, 0), 100) / 1000;
        while (city.acc >= DT) {
          city.acc -= DT;
          city.step(params, pointer);
        }
        city.render(grid, params);
      },
      staticFrame(grid) {
        const s = new City(7);
        s.allowLightning = false;
        s.layout(grid.cols, grid.rows);
        s.prefill(params);
        for (let k = 0; k < 150; k += 1) s.step(params, null);
        s.render(grid, params);
      },
    };
  },
};

export default rainCity;

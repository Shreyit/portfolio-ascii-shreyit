// Aurora pines: a winter night. Aurora curtains (travelling folded ribbons
// with shimmering vertical rays) over layered mountains and pines, a log
// cabin with a lit window and chimney smoke, and falling snow that settles
// into a column heightmap and slumps at an angle of repose.
import type { AsciiGrid } from "@/components/ascii/engine/grid";
import type { AsciiScene, PointerInput } from "@/components/ascii/engine/scene";
import {
  CH,
  bayer8,
  SceneColors,
  clamp,
  fbm,
  hash2,
  mixHex,
  noise2,
  rng,
  smoothstep,
} from "./kit";
import type { SceneDef, SceneParams } from "./types";

// ---------------------------------------------------------------- palette
const pal = new SceneColors();
const SKY = pal.ramp(
  ["#03051a", "#070b26", "#0d1434", "#141e40", "#1a2848"],
  10,
);
const AUR_HUES = ["#3dffa0", "#2ee6cf", "#8c6cff", "#e05cf0"];
const AUR: number[] = [];
for (const h of AUR_HUES) {
  AUR.push(pal.add(mixHex("#0c2236", h, 0.4)));
  AUR.push(pal.add(mixHex("#0c2236", h, 0.62)));
  AUR.push(pal.add(mixHex("#0c2236", h, 0.85)));
  AUR.push(pal.add(mixHex(h, "#f0fff8", 0.3)));
}
// Faint aurora glow on the sky: [zone(2)][hue green/violet][level 2].
const GLOW: number[] = [];
for (const base of ["#0a1030", "#17244c"]) {
  for (const h of ["#2ee6a8", "#9a5cff"]) {
    GLOW.push(pal.add(mixHex(base, h, 0.07)));
    GLOW.push(pal.add(mixHex(base, h, 0.15)));
  }
}
const MT_BG = pal.add("#1e2a4c");
const MT_SNOW = pal.add("#3c4b7a");
const MT_FG = pal.add("#5d6d9c");
const RG_BG = pal.add("#2b3960");
const RG_HI = pal.add("#43537e");
const RG_FG = pal.add("#62739e");
const PM_BG = pal.add("#0a171c");
const PM_FG = pal.add("#24463f");
const PN_BG = pal.add("#0a1e17");
const PN_FG = pal.add("#22503a");
const PN_EDGE = pal.add("#2f6c4c");
const PSNOW1 = pal.add("#9fb6c9");
const PSNOW2 = pal.add("#d4e1ef");
const TRUNK = pal.add("#3d2b1f");
// Snow, dark (shadowed) to bright (lit surface).
const SNOW = pal.ramp(
  ["#34405f", "#52648b", "#7d90b6", "#a9bbd9", "#d2def0", "#eef4fc"],
  7,
);
const WARM = [pal.add("#a8927e"), pal.add("#cfae88"), pal.add("#ecc898")];
const ROOF_BG = pal.add("#2a1d1a");
const ROOF_FG = pal.add("#5c402f");
const LOG_BG = pal.add("#3a2417");
const LOG_FG = pal.add("#7c5434");
const LOG_END = pal.add("#a8774c");
const WIN = [pal.add("#d9822b"), pal.add("#f4a640"), pal.add("#ffd27a")];
const DOOR = pal.add("#1c120c");
const STONE_BG = pal.add("#3b3d4a");
const STONE_FG = pal.add("#70728a");
const SMOKE = pal.ramp(["#2c3350", "#4a5274", "#727a9a", "#a4aac4"], 4);
const FLAKE = [pal.add("#5e6c98"), pal.add("#aebbd8"), SNOW[6]!];
const STAR = [pal.add("#4c5682"), pal.add("#9aa6cf"), SNOW[6]!];

// ------------------------------------------------------------------ layers
const L_SKY = 0;
const L_MTN = 1;
const L_RIDGE = 2;
const L_PMID = 3;
const L_TREE = 4;
const L_CABIN = 5;
const L_WIN = 6;
const L_UNDER = 7;

const C = (s: string) => s.charCodeAt(0);
const STEP = 1 / 30;
const MAXF = 1600;
const MAXS = 140;
const SNOW_MIN = -6; // a scoop can dig 6 px into the old snowpack

export class Sim {
  W: number;
  H: number;
  N: number;
  PH: number;
  rand: () => number;
  t = 0;
  at = 0; // aurora clock (runs at a param-dependent rate)
  acc = 0;
  spawnAcc = 0;
  smokeAcc = 0;
  scoopAcc = 0;
  sweep = 0;

  // static background
  bc: Uint16Array;
  bf: Uint8Array;
  bb: Uint8Array;
  layer: Uint8Array;
  warm: Float32Array;
  shade: Float32Array;
  mtn: Float32Array;
  ridge: Float32Array;
  terr: Float32Array;
  // dynamic snow: extra depth (px) per column, and per-cell ledge load
  snow: Float32Array;
  ledgeCap: Float32Array;
  ledge: Float32Array;
  ledges: Int32Array;
  // frame buffers
  fc: Uint16Array;
  ff: Uint8Array;
  fb: Uint8Array;
  zb: Float32Array;
  dens: Float32Array;
  groundTop: Int32Array;
  sDraw: Float32Array;
  // aurora per-column scratch (3 ribbons)
  aBase: Float32Array;
  aAmp: Float32Array;
  // flakes / clumps
  fx = new Float32Array(MAXF);
  fy = new Float32Array(MAXF);
  fvx = new Float32Array(MAXF);
  fvy = new Float32Array(MAXF);
  fz = new Float32Array(MAXF);
  fph = new Float32Array(MAXF);
  fm = new Float32Array(MAXF);
  fk = new Uint8Array(MAXF);
  nf = 0;
  // smoke
  sx = new Float32Array(MAXS);
  sy = new Float32Array(MAXS);
  svx = new Float32Array(MAXS);
  svy = new Float32Array(MAXS);
  sage = new Float32Array(MAXS);
  slife = new Float32Array(MAXS);
  ns = 0;
  chimX = 0;
  chimY = 0;

  constructor(W: number, H: number, seed: number) {
    this.W = W;
    this.H = H;
    this.N = W * H;
    this.PH = H * 2;
    this.rand = rng(seed);
    const N = this.N;
    this.bc = new Uint16Array(N);
    this.bf = new Uint8Array(N);
    this.bb = new Uint8Array(N);
    this.layer = new Uint8Array(N);
    this.warm = new Float32Array(N);
    this.shade = new Float32Array(N);
    this.mtn = new Float32Array(W);
    this.ridge = new Float32Array(W);
    this.terr = new Float32Array(W);
    this.snow = new Float32Array(W);
    this.ledgeCap = new Float32Array(N);
    this.ledge = new Float32Array(N);
    this.fc = new Uint16Array(N);
    this.ff = new Uint8Array(N);
    this.fb = new Uint8Array(N);
    this.zb = new Float32Array(N);
    this.dens = new Float32Array(N);
    this.groundTop = new Int32Array(W);
    this.sDraw = new Float32Array(W);
    this.aBase = new Float32Array(W * 3);
    this.aAmp = new Float32Array(W * 3);
    this.ledges = this.build();
    // initial snowpack and some fresh snow on the branches
    for (let x = 0; x < W; x += 1) {
      this.snow[x] = 1.5 + 2 * noise2(x * 0.15, 0, 77);
    }
    for (let k = 0; k < this.ledges.length; k += 1) {
      const i = this.ledges[k]!;
      this.ledge[i] = this.ledgeCap[i]! * (0.35 + 0.5 * this.rand());
    }
    // fill the air with flakes so the first frame is not empty
    const n0 = Math.round(420 * (W / 132) * (H / 40));
    for (let k = 0; k < n0; k += 1) {
      this.spawnFlake(this.rand() * H);
    }
  }

  /** Lays out terrain, mountains, pines and the cabin into static buffers. */
  build(): Int32Array {
    const { W, H, PH } = this;
    const cabW = Math.round(clamp(W * 0.13, 11, 20));
    const cabX0 = Math.round(W * 0.6 - cabW / 2);
    const cabCx = cabX0 + cabW / 2;
    const tf = (x: number) => {
      const u = x / (W - 1);
      return (
        PH *
        (0.7 +
          0.11 * u -
          0.03 * Math.sin(u * 5.3 + 0.8) +
          0.012 * Math.sin(u * 15 + 1.7))
      );
    };
    const tCab = tf(cabCx);
    // a range of tent-shaped peaks (u, height as a fraction of PH)
    const PEAKS = [
      [0.05, 0.13],
      [0.2, 0.2],
      [0.33, 0.12],
      [0.47, 0.17],
      [0.66, 0.24],
      [0.8, 0.14],
      [0.95, 0.19],
    ];
    const slope = (0.75 * W) / PH; // 0.75 px per column
    const peaks = (u: number) => {
      let m = 0.02;
      for (const [pu, ph] of PEAKS) {
        m = Math.max(m, ph! - Math.abs(u - pu!) * slope);
      }
      return m;
    };
    for (let x = 0; x < W; x += 1) {
      const u = x / (W - 1);
      const p = smoothstep(cabW / 2 + 7, cabW / 2 + 1, Math.abs(x - cabCx));
      const T = tf(x) * (1 - p) + tCab * p;
      this.terr[x] = T;
      const R = Math.min(
        T - 3,
        PH * (0.615 - (fbm(u * 3.1 + 5, 2.3, 3, 23) - 0.5) * 0.18),
      );
      this.ridge[x] = R;
      this.mtn[x] = Math.min(
        R - 2,
        PH * (0.58 - peaks(u) - (fbm(u * 9, 1.3, 3, 12) - 0.5) * 0.05),
      );
    }
    // pixel layer colours: sky / mountain / ridge / under-terrain
    const pxLayer = (x: number, p: number) =>
      p >= this.terr[x]!
        ? L_UNDER
        : p >= this.ridge[x]!
          ? L_RIDGE
          : p >= this.mtn[x]!
            ? L_MTN
            : L_SKY;
    const skyAt = (y: number) =>
      SKY[Math.min(9, Math.floor(clamp(y / (H * 0.56)) * 9.99))]!;
    const pxBg = (l: number, x: number, y: number) =>
      l === L_SKY
        ? skyAt(y)
        : l === L_MTN
          ? MT_BG
          : l === L_RIDGE
            ? RG_BG
            : SNOW[0]!;
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const i = y * W + x;
        const lt = pxLayer(x, 2 * y);
        const lb = pxLayer(x, 2 * y + 1);
        let ch = 32;
        let fg = 0;
        let bg = pxBg(lt, x, y);
        if (lt !== lb) {
          // silhouette edge inside the cell: half block, exact pixels
          ch = CH.lower;
          fg = pxBg(lb, x, y);
          if (lb === L_RIDGE) fg = RG_HI;
          if (lb === L_MTN) fg = MT_SNOW;
        } else if (lt === L_MTN) {
          // moonless snow faces: flanks facing left catch the aurora
          // light, right flanks fall into shadow; couloir streaks follow
          // the fall line
          const dm =
            this.mtn[Math.min(W - 1, x + 2)]! - this.mtn[Math.max(0, x - 2)]!;
          const depth = (2 * y - this.mtn[x]!) / (PH * 0.14);
          const f =
            fbm(x * 0.11, y * 0.35, 3, 31) -
            dm * 0.12 +
            0.2 * (1 - clamp(depth));
          const h = hash2(x, y, 33);
          if (f > 0.62) {
            bg = MT_SNOW;
            if (h < 0.35) {
              ch = dm < -0.3 ? C("/") : dm > 0.3 ? C("\\") : C("'");
              fg = MT_FG;
            }
          } else if (h < 0.3) {
            ch = dm < -0.3 ? C("/") : dm > 0.3 ? C("\\") : C(".");
            fg = f > 0.5 ? MT_FG : MT_SNOW;
          }
        } else if (lt === L_RIDGE) {
          const near = 2 * y - this.ridge[x]! < 3;
          if (near) bg = RG_HI;
          const h = hash2(x, y, 35);
          if (h < 0.25) {
            ch = h < 0.1 ? C(",") : C(".");
            fg = RG_FG;
          }
        } else if (lt === L_UNDER) {
          if (hash2(x, y, 37) < 0.3) {
            ch = C(":");
            fg = SNOW[1]!;
          }
        }
        this.bc[i] = ch;
        this.bf[i] = fg;
        this.bb[i] = bg;
        this.layer[i] = lt === lb ? lt : lt === L_SKY ? L_MTN : lb;
      }
    }
    // mid-distance pines along the ridge
    for (let x = 1; x < W - 1; x += 1) {
      const dense = smoothstep(0.22, 0.55, noise2(x * 0.09, 0, 43));
      if (hash2(x, 1, 41) > 0.6 * dense) continue;
      const h = Math.max(2, Math.round((2 + hash2(x, 2, 41) * 2.6) * (H / 40)));
      const base = Math.floor(this.ridge[x]! / 2) + 1;
      this.pine(x, base, h, 0, L_PMID, PM_BG, PM_FG, PM_FG, 0.9, 51);
    }
    // near pines rooted on the hillside, back to front
    const trees: [number, number][] = [
      [0.47, 0.17],
      [0.24, 0.24],
      [0.79, 0.24],
      [0.17, 0.31],
      [0.1, 0.43],
      [0.885, 0.42],
      [0.035, 0.56],
      [0.965, 0.52],
    ];
    for (const [u, hf] of trees) {
      const cx = Math.round(u * (W - 1));
      const h = Math.max(4, Math.round(hf * H));
      const base = Math.floor((this.terr[cx]! + 1) / 2);
      const tr = Math.max(1, Math.round(h * 0.1));
      this.pine(cx, base, h, tr, L_TREE, PN_BG, PN_FG, PN_EDGE, 1.2, 61 + cx);
      // soft blue shadow pooled around the trunk on the snow
      const rx = h * 0.45 + 2;
      for (let y = base - 3; y < Math.min(H, base + 4); y += 1) {
        for (let x = Math.floor(cx - rx); x <= cx + rx + 3; x += 1) {
          if (x < 0 || x >= W || y < 0) continue;
          const d = Math.hypot((x - cx - 1.5) / rx, (y - base - 0.5) / 2.2);
          const i = y * W + x;
          if (d < 1) this.shade[i] = Math.max(this.shade[i]!, (1 - d) * 1.6);
        }
      }
    }
    this.cabin(cabX0, cabW, tCab);
    // exposed tops of trees and the cabin collect snow
    const list: number[] = [];
    for (let y = 1; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const i = y * W + x;
        const l = this.layer[i]!;
        if (l !== L_TREE && l !== L_CABIN) continue;
        if (2 * y + 1 >= this.terr[x]!) continue;
        const la = this.layer[i - W]!;
        if (la === L_TREE || la === L_CABIN || la === L_WIN) continue;
        this.ledgeCap[i] = l === L_CABIN ? 1.6 : 1;
        list.push(i);
      }
    }
    return Int32Array.from(list);
  }

  /** A tiered pine: '/' '\' edges over whatever is behind, textured crown. */
  pine(
    cx: number,
    base: number,
    h: number,
    trunk: number,
    layer: number,
    bg: number,
    fg: number,
    edge: number,
    spread: number,
    seed: number,
  ) {
    const { W, H } = this;
    const top = base - trunk - h + 1;
    const nT = Math.max(1, Math.round(h / 3.3));
    const tl = h / nT;
    for (let r = 0; r < h; r += 1) {
      const y = top + r;
      if (y < 0 || y >= H) continue;
      const t = Math.min(nT - 1, Math.floor(r / tl));
      const k = r - t * tl;
      const w = r === 0 ? 0 : Math.floor(0.35 + (k * 0.95 + t * 0.85) * spread);
      const wl = w + (w > 1 && hash2(cx, y, seed) < 0.3 ? 1 : 0);
      const wr = w + (w > 1 && hash2(cx, y, seed + 1) < 0.3 ? 1 : 0);
      for (let x = cx - wl; x <= cx + wr; x += 1) {
        if (x < 0 || x >= W) continue;
        const i = y * W + x;
        this.layer[i] = layer;
        if (w === 0) {
          this.bc[i] = C("^");
          this.bf[i] = edge;
        } else if (x === cx - wl) {
          this.bc[i] = C("/");
          this.bf[i] = edge;
        } else if (x === cx + wr) {
          this.bc[i] = C("\\");
          this.bf[i] = edge;
        } else {
          const hh = hash2(x, y, seed + 7);
          this.bc[i] =
            hh < 0.45 ? C("^") : hh < 0.6 ? C("'") : hh < 0.68 ? C("*") : 32;
          this.bf[i] = fg;
          this.bb[i] = bg;
        }
      }
    }
    for (let y = base - trunk + 1; y <= base; y += 1) {
      if (y < 0 || y >= H || cx < 0 || cx >= W) continue;
      const i = y * W + cx;
      this.layer[i] = layer;
      this.bc[i] = trunk > 1 || layer === L_TREE ? CH.full : C("|");
      this.bf[i] = TRUNK;
    }
  }

  /** Log cabin: hip roof, log walls, lit window, door and a stone chimney. */
  cabin(x0: number, cw: number, tCab: number) {
    const { W, H } = this;
    const wh = H >= 34 ? 4 : 3;
    const rh = H >= 34 ? 4 : 3;
    // walls stand on the usual snow line and reach down into the pack
    const br = Math.ceil(tCab / 2);
    const wallTop = Math.floor((tCab - 3) / 2) - wh + 1;
    const roofTop = wallTop - rh;
    const put = (
      x: number,
      y: number,
      ch: number,
      fg: number,
      bg: number,
      l: number,
    ) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      const i = y * W + x;
      this.bc[i] = ch;
      this.bf[i] = fg;
      if (bg) this.bb[i] = bg;
      this.layer[i] = l;
    };
    for (let i = 0; i < rh; i += 1) {
      const y = roofTop + i;
      const L = x0 - 2 + (rh - 1 - i);
      const R = x0 + cw + 1 - (rh - 1 - i);
      for (let x = L; x <= R; x += 1) {
        if (x === L) put(x, y, C("/"), ROOF_FG, 0, L_CABIN);
        else if (x === R) put(x, y, C("\\"), ROOF_FG, 0, L_CABIN);
        else
          put(
            x,
            y,
            (x + i) % 3 === 0 ? C("/") : C("="),
            ROOF_FG,
            ROOF_BG,
            L_CABIN,
          );
      }
    }
    for (let y = wallTop; y <= br; y += 1) {
      for (let x = x0; x < x0 + cw; x += 1) {
        const corner = x === x0 || x === x0 + cw - 1;
        put(
          x,
          y,
          corner ? C("@") : C("="),
          corner ? LOG_END : LOG_FG,
          LOG_BG,
          L_CABIN,
        );
      }
    }
    // window (bg flickers with the fire inside) and door
    const wy1 = wallTop + 1;
    const wy2 = wallTop + (wh >= 4 ? 2 : 1);
    for (let y = wy1; y <= wy2; y += 1) {
      for (let x = x0 + 2; x <= x0 + 6; x += 1) {
        put(
          x,
          y,
          x === x0 + 4 ? C("|") : y === wy2 && wy2 > wy1 ? C("_") : 32,
          DOOR,
          WIN[1]!,
          L_WIN,
        );
      }
    }
    for (let y = wallTop + 1; y <= br; y += 1) {
      for (let x = x0 + cw - 5; x <= x0 + cw - 4; x += 1) {
        put(
          x,
          y,
          x === x0 + cw - 4 && y === wallTop + 2 ? C(".") : C("|"),
          LOG_FG,
          DOOR,
          L_CABIN,
        );
      }
    }
    const chx = x0 + cw - 4;
    for (let y = roofTop - 2; y <= roofTop; y += 1) {
      for (let x = chx; x <= chx + 1; x += 1) {
        put(
          x,
          y,
          y === roofTop - 2 ? CH.upper : C("#"),
          STONE_FG,
          STONE_BG,
          L_CABIN,
        );
      }
    }
    this.chimX = chx + 1;
    this.chimY = roofTop - 2;
    // warm window light spilling onto the snow below and in front
    const wx = x0 + 4;
    const wyc = (wy1 + wy2) / 2;
    const rad = W * 0.05 + 4;
    for (let y = Math.max(0, wy1); y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const d = Math.hypot(x - wx, (y - wyc) * 2.2) / rad;
        if (d < 1) this.warm[y * W + x] = (1 - d) * (1 - d);
      }
    }
  }

  spawnFlake(y: number) {
    if (this.nf >= MAXF) return;
    const k = this.nf;
    this.nf += 1;
    const r = this.rand;
    const z = r() ** 1.4;
    this.fx[k] = r() * (this.W + 8) - 4;
    this.fy[k] = y;
    this.fz[k] = z;
    this.fvx[k] = 0;
    this.fvy[k] = 2 + 5 * z;
    this.fph[k] = r() * 6.283;
    this.fk[k] = 0;
    this.fm[k] = 0.24;
  }

  spawnClump(x: number, y: number, vx: number, vy: number, m: number) {
    if (this.nf >= MAXF) return;
    const k = this.nf;
    this.nf += 1;
    this.fx[k] = x;
    this.fy[k] = y;
    this.fvx[k] = vx;
    this.fvy[k] = vy;
    this.fz[k] = 1;
    this.fph[k] = 0;
    this.fk[k] = 1;
    this.fm[k] = m;
  }

  kill(k: number) {
    const j = this.nf - 1;
    this.fx[k] = this.fx[j]!;
    this.fy[k] = this.fy[j]!;
    this.fvx[k] = this.fvx[j]!;
    this.fvy[k] = this.fvy[j]!;
    this.fz[k] = this.fz[j]!;
    this.fph[k] = this.fph[j]!;
    this.fk[k] = this.fk[j]!;
    this.fm[k] = this.fm[j]!;
    this.nf = j;
  }

  surf(x: number) {
    return this.terr[x]! - this.snow[x]!;
  }

  step(p: SceneParams, ptr: PointerInput | null) {
    const dt = STEP;
    const { W, H } = this;
    const r = this.rand;
    this.t += dt;
    const t = this.t;
    const wind = clamp(p.wind ?? 0.8, -3, 3);
    const fall = clamp(p.snowfall ?? 1, 0, 3);
    const aur = clamp(p.aurora ?? 1, 0, 2);
    const tanR = Math.tan((clamp(p.repose ?? 34, 10, 70) * Math.PI) / 180);
    this.at += dt * (0.5 + 0.5 * aur);
    const gust = ptr && ptr.active;
    const px = ptr ? ptr.x : 0;
    const py = ptr ? ptr.y : 0;

    // spawn flakes at the top
    this.spawnAcc += fall * 75 * (W / 132) * dt;
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      this.spawnFlake(-0.5 - r());
    }

    // flakes: drag toward a terminal velocity + wind + turbulent flutter
    for (let k = this.nf - 1; k >= 0; k -= 1) {
      let x = this.fx[k]!;
      let y = this.fy[k]!;
      let vx = this.fvx[k]!;
      let vy = this.fvy[k]!;
      const z = this.fz[k]!;
      const clump = this.fk[k] === 1;
      if (clump) {
        vy += 24 * dt; // ballistic chunk of snow
        vx += (wind * 3 - vx) * 0.5 * dt;
      } else {
        const turb = noise2(x * 0.07 + t * 0.35, y * 0.13 - t * 0.25, 3) - 0.5;
        const tx =
          wind * (1.5 + 4.5 * z) +
          turb * 7 * (0.5 + z) +
          Math.sin(t * (1.3 + z) + this.fph[k]!) * 1.3;
        const ty = 2.4 + 5.2 * z + turb * 1.5;
        const kd = Math.min(1, 2.6 * dt);
        vx += (tx - vx) * kd;
        vy += (ty - vy) * kd;
      }
      if (gust) {
        // pointer gust: radial push, falling off with distance
        const dx = x - px;
        const dy = (y - py) * 2;
        const d2 = dx * dx + dy * dy;
        if (d2 < 100) {
          const d = Math.sqrt(d2) + 0.5;
          const f = (1 - d / 10.5) * (1 - d / 10.5) * 110 * dt;
          vx += (dx / d) * f;
          vy += (dy / d) * f * 0.5;
        }
      }
      x += vx * dt;
      y += vy * dt;
      if (!clump) {
        if (x < -4) x += W + 8;
        else if (x > W + 4) x -= W + 8;
      }
      this.fx[k] = x;
      this.fy[k] = y;
      this.fvx[k] = vx;
      this.fvy[k] = vy;
      if (y > H + 1 || y < -12 || x < -6 || x > W + 6) {
        this.kill(k);
        continue;
      }
      const cx = Math.floor(x);
      const cy = Math.floor(y);
      if (cx < 0 || cx >= W || cy < 0 || cy >= H) continue;
      if (z < 0.45) {
        // far flakes vanish behind the mountains / ridge
        const line =
          this.mtn[cx]! + (this.ridge[cx]! - this.mtn[cx]!) * (z / 0.45);
        if (y * 2 >= line) this.kill(k);
        continue;
      }
      if (vy > 0 && y * 2 >= this.surf(cx)) {
        this.snow[cx] = this.snow[cx]! + this.fm[k]!;
        this.kill(k);
        continue;
      }
      const i = cy * W + cx;
      const l = this.layer[i]!;
      if (vy > 0 && (l === L_TREE || l === L_CABIN || l === L_WIN)) {
        if (this.ledgeCap[i]! > 0 && r() < 0.6) {
          this.ledge[i] = this.ledge[i]! + this.fm[k]! * 0.5;
          this.kill(k);
        } else if (l !== L_TREE || r() < 0.06) {
          this.kill(k);
        }
      }
    }

    // ledges: settle, wind-strip spindrift, unload when overloaded
    const strip = Math.max(0, Math.abs(wind) - 1.3);
    for (let n = 0; n < this.ledges.length; n += 1) {
      const i = this.ledges[n]!;
      let a = this.ledge[i]! * (1 - dt / 90);
      const x = i % W;
      const y = (i - x) / W;
      if (strip > 0 && a > 0.1 && r() < strip * 0.006 * a) {
        a -= 0.1;
        this.spawnClump(x + 0.5, y - 0.2, wind * 2, -1.5, 0.1);
      }
      const cap = this.ledgeCap[i]!;
      if (a > cap) {
        // a laden branch / roof edge sheds its load
        const lumps = 3;
        for (let q = 0; q < lumps; q += 1) {
          this.spawnClump(
            x + r(),
            y + 0.6,
            (r() - 0.5) * 3 + wind,
            0.5 + r() * 2,
            (a * 0.65) / lumps,
          );
        }
        a *= 0.35;
      }
      if (ptr && ptr.down && a > 0.05) {
        const dx = x + 0.5 - px;
        const dy = (y + 0.5 - py) * 2;
        if (dx * dx + dy * dy < 16) {
          this.spawnClump(
            x + 0.5,
            y,
            Math.sign(dx || 1) * (3 + r() * 6),
            -6 - r() * 6,
            a,
          );
          a = 0;
        }
      }
      this.ledge[i] = a;
    }

    // pointer scoop: dig the snowpack and fling it
    if (ptr && ptr.down) {
      for (let x = Math.floor(px - 4); x <= Math.ceil(px + 4); x += 1) {
        if (x < 0 || x >= W) continue;
        const sr = this.surf(x) / 2;
        if (Math.abs(sr - py) > 3) continue;
        const f = clamp(1 - Math.abs(x + 0.5 - px) / 4.5);
        const take = Math.min(this.snow[x]! - SNOW_MIN, 0.55 * f);
        if (take <= 0) continue;
        this.snow[x] = this.snow[x]! - take;
        this.scoopAcc += take;
        while (this.scoopAcc > 0.35) {
          this.scoopAcc -= 0.35;
          const dir = x + 0.5 - px || r() - 0.5;
          this.spawnClump(
            x + r(),
            sr - 0.4,
            Math.sign(dir) * (3 + r() * 9) + wind,
            -7 - r() * 9,
            0.35,
          );
        }
      }
    }

    // snowpack: angle-of-repose slumping (falling-sand on columns)
    const sn = this.snow;
    for (let pass = 0; pass < 2; pass += 1) {
      this.sweep ^= 1;
      for (let n = 0; n < W - 1; n += 1) {
        const a = this.sweep ? n : W - 2 - n;
        const b = a + 1;
        const d = this.surf(b) - this.surf(a); // >0: a stands higher
        if (d > tanR) {
          const m = Math.min(sn[a]! - SNOW_MIN, (d - tanR) * 0.3);
          if (m > 0) {
            sn[a] = sn[a]! - m;
            sn[b] = sn[b]! + m;
          }
        } else if (-d > tanR) {
          const m = Math.min(sn[b]! - SNOW_MIN, (-d - tanR) * 0.3);
          if (m > 0) {
            sn[b] = sn[b]! - m;
            sn[a] = sn[a]! + m;
          }
        }
      }
    }
    // wind creep (saltation) downwind, and slow compaction of the pack
    const creep = Math.max(0, Math.abs(wind) - 0.3) * 0.05 * dt;
    const dir = wind >= 0 ? 1 : -1;
    for (let n = 0; n < W; n += 1) {
      const x = dir > 0 ? W - 1 - n : n;
      const v = sn[x]!;
      if (v > 0) {
        const q = Math.min(v, 1.5) * creep;
        sn[x] = v - q - v * (dt / 45);
        const xn = x + dir;
        if (xn >= 0 && xn < W) sn[xn] = sn[xn]! + q;
      } else if (v < 0) {
        sn[x] = v * (1 - dt / 120); // holes heal slowly
      }
      if (!(sn[x]! < 60)) sn[x] = 60;
    }

    // chimney smoke: buoyant puffs drifting with the wind, expanding
    this.smokeAcc += 9 * dt;
    while (this.smokeAcc >= 1 && this.ns < MAXS) {
      this.smokeAcc -= 1;
      const k = this.ns;
      this.ns += 1;
      this.sx[k] = this.chimX + (r() - 0.5) * 1.2;
      this.sy[k] = this.chimY;
      this.svx[k] = wind * 0.4 + (r() - 0.5);
      this.svy[k] = -2.5 - r();
      this.sage[k] = 0;
      this.slife[k] = 4 + r() * 3;
    }
    if (this.smokeAcc > 1) this.smokeAcc = 1;
    for (let k = this.ns - 1; k >= 0; k -= 1) {
      const age = this.sage[k]! + dt;
      const life = this.slife[k]!;
      if (age >= life) {
        const j = this.ns - 1;
        this.sx[k] = this.sx[j]!;
        this.sy[k] = this.sy[j]!;
        this.svx[k] = this.svx[j]!;
        this.svy[k] = this.svy[j]!;
        this.sage[k] = this.sage[j]!;
        this.slife[k] = this.slife[j]!;
        this.ns = j;
        continue;
      }
      const x = this.sx[k]!;
      const y = this.sy[k]!;
      let vx = this.svx[k]!;
      let vy = this.svy[k]!;
      const rise = clamp(this.chimY - y, 0, 30);
      const turb = noise2(x * 0.2 - t * 0.4, y * 0.3 + t * 0.6, 9) - 0.5;
      vy += (-2 * (1 - age / life) - vy) * 1.2 * dt + turb * 2 * dt;
      vx += (wind * (2.2 + rise * 0.6) + turb * 4 - vx) * 1.1 * dt;
      if (gust) {
        const dx = x - px;
        const dy = (y - py) * 2;
        const d2 = dx * dx + dy * dy;
        if (d2 < 100) {
          const d = Math.sqrt(d2) + 0.5;
          const f = (1 - d / 10.5) * (1 - d / 10.5) * 60 * dt;
          vx += (dx / d) * f;
          vy += (dy / d) * f * 0.5;
        }
      }
      this.svx[k] = vx;
      this.svy[k] = vy;
      this.sx[k] = x + vx * dt;
      this.sy[k] = y + vy * dt;
      this.sage[k] = age;
    }
  }

  /** Composites the whole frame into the grid. */
  draw(grid: AsciiGrid, p: SceneParams) {
    const { W, H, N } = this;
    const fc = this.fc;
    const ff = this.ff;
    const fb = this.fb;
    const t = this.t;
    const at = this.at;
    const aur = clamp(p.aurora ?? 1, 0, 2);

    // aurora ribbons: per-column base height and brightness (with rays)
    for (let k = 0; k < 3; k += 1) {
      const y0 = H * (k === 0 ? 0.33 : k === 1 ? 0.22 : 0.4);
      const amp = H * (k === 0 ? 0.06 : k === 1 ? 0.05 : 0.035);
      const fx = (6.283 * (k === 0 ? 1.2 : k === 1 ? 2.1 : 0.8)) / W;
      const w = k === 1 ? -0.13 : 0.1 + k * 0.03;
      const dir = k === 1 ? -1 : 1;
      const gain = k === 2 ? 0.7 : k === 1 ? 0.95 : 1.25;
      for (let x = 0; x < W; x += 1) {
        const b =
          y0 +
          amp * Math.sin(x * fx + at * w * 6 + k * 2) +
          amp * 0.6 * Math.sin(x * fx * 2.7 - at * w * 8 + k) +
          (noise2(x * 0.05 + at * 0.08 * dir, k * 7.3, 5) - 0.5) * amp * 1.6;
        this.aBase[k * W + x] = b;
      }
      for (let x = 0; x < W; x += 1) {
        const b0 = this.aBase[k * W + Math.max(0, x - 1)]!;
        const b1 = this.aBase[k * W + Math.min(W - 1, x + 1)]!;
        const fold = 1 + 1.6 * Math.min(1, Math.abs(b1 - b0) * 0.9);
        const curtain = smoothstep(
          0.28,
          0.72,
          noise2(x * 0.035 - at * 0.07 * dir, k * 13.1, 6),
        );
        const ray =
          (0.15 +
            1.1 * noise2(x * 0.5 + at * 0.9 * dir, at * 1.4 + k * 31, 7) ** 2) *
          (0.5 + 0.9 * noise2(x * 1.9, at * 3.2 + k * 3, 8) ** 2);
        this.aAmp[k * W + x] = gain * curtain * fold * ray * aur;
      }
    }

    // background + sky
    for (let y = 0; y < H; y += 1) {
      const zone = y < H * 0.24 ? 0 : 1;
      for (let x = 0; x < W; x += 1) {
        const i = y * W + x;
        const l = this.layer[i]!;
        let ch = this.bc[i]!;
        let fg = this.bf[i]!;
        let bg = this.bb[i]!;
        if (l === L_SKY) {
          let v = 0;
          let hue = 0;
          for (let k = 0; k < 3; k += 1) {
            const a = this.aAmp[k * W + x]!;
            if (a < 0.01) continue;
            const d = this.aBase[k * W + x]! - y; // rows above the lower edge
            const Hk = H * (k === 1 ? 0.17 : k === 0 ? 0.24 : 0.2);
            const c =
              d >= 0 ? a * Math.exp((-d / Hk) * 2.3) : a * Math.exp(d * 1.4);
            v += c;
            hue += c * clamp(d / (Hk * 1.05));
          }
          if (v > 0.085) {
            const hh = hue / v;
            const band = Math.min(3, Math.floor(hh * 4));
            const lvl = v < 0.18 ? 0 : v < 0.32 ? 1 : v < 0.52 ? 2 : 3;
            ch =
              v < 0.14
                ? C(".")
                : v < 0.21
                  ? C("'")
                  : v < 0.32
                    ? C(":")
                    : v < 0.5
                      ? C("!")
                      : C("|");
            fg = AUR[band * 4 + lvl]!;
            if (v > 0.16) {
              bg = GLOW[zone * 4 + (hh < 0.5 ? 0 : 2) + (v > 0.42 ? 1 : 0)]!;
            }
          } else {
            const hs = hash2(x, y, 5);
            if (hs < 0.03) {
              const tw = noise2(t * 1.8 + hs * 300, x * 0.3, 9);
              const b = hash2(x, y, 6) * 0.7 + tw * 0.5;
              ch = b > 0.95 ? C("+") : b > 0.6 ? C("·") : C(".");
              fg = STAR[b > 0.85 ? 2 : b > 0.5 ? 1 : 0]!;
            }
          }
        } else if (l === L_WIN) {
          const f = noise2(t * 2.5, 0.5, 9) + 0.3 * noise2(t * 9, 3.5, 9);
          bg = WIN[f < 0.5 ? 0 : f < 0.85 ? 1 : 2]!;
        }
        const cap = this.ledgeCap[i]!;
        if (cap > 0) {
          const a = this.ledge[i]! / cap;
          if (l === L_CABIN && bg === ROOF_BG && a > 0.25) {
            ch = CH.upper;
            fg = a > 0.55 ? SNOW[5]! : SNOW[3]!;
          } else if (a > 0.18) {
            fg = a > 0.45 ? PSNOW2 : PSNOW1;
          }
          if (l === L_CABIN && a > 0.75 && y > 0) {
            const j = i - W;
            if (this.layer[j]! <= L_PMID) {
              fc[j] = CH.lower;
              ff[j] = SNOW[a > 0.95 ? 5 : 4]!;
            }
          }
        }
        fc[i] = ch;
        ff[i] = fg;
        fb[i] = bg;
        this.zb[i] = 0;
      }
    }

    // snowpack: half-block surface (drawn from a lightly smoothed profile),
    // body shaded by depth with an ASCII dither between snow tones
    const sd = this.sDraw;
    for (let x = 0; x < W; x += 1) {
      const a = this.surf(Math.max(0, x - 1));
      const c = this.surf(Math.min(W - 1, x + 1));
      sd[x] = 0.25 * a + 0.5 * this.surf(x) + 0.25 * c;
    }
    for (let x = 0; x < W; x += 1) {
      const S = sd[x]!;
      const sp = Math.max(0, Math.round(S));
      const gr = sp >> 1;
      this.groundTop[x] = gr;
      const sl = (sd[Math.min(W - 1, x + 2)]! - sd[Math.max(0, x - 2)]!) * 0.25;
      const lit = clamp(
        0.62 - sl * 1.4 + (noise2(x * 0.15, 0, 71) - 0.5) * 0.2,
      );
      const surfC = SNOW[lit > 0.66 ? 6 : lit > 0.4 ? 5 : 4]!;
      for (let y = gr; y < H; y += 1) {
        const i = y * W + x;
        const wm = this.warm[i]!;
        if (y === gr && (sp & 1) === 1) {
          fc[i] = CH.lower;
          ff[i] = wm > 0.3 ? WARM[2]! : surfC;
          continue;
        }
        const depth = (2 * y + 1 - S) / 2; // rows below the surface
        const und = noise2(x * 0.08, y * 0.25, 73) - 0.5;
        // tone: lit crust at the top, cooler and darker deeper down
        const L = clamp(
          5.4 -
            Math.min(depth, 6) * 0.3 +
            und * 0.25 +
            (lit - 0.5) * 0.6 -
            this.shade[i]!,
          2,
          5.99,
        );
        const base = Math.floor(L);
        const fr = L - base + (bayer8(x, y) - 0.5) * 0.3;
        let bg = SNOW[base]!;
        let fg = SNOW[base + 1]!;
        if (wm > 0.2 && depth < 4) {
          bg = WARM[wm > 0.6 ? 1 : 0]!;
          fg = WARM[2]!;
        }
        const h = hash2(x, y, 81);
        let ch = 32;
        if (h < 0.012 && noise2(t * 2 + h * 900, x, 83) > 0.6) {
          ch = C("*"); // glint
          fg = SNOW[6]!;
        } else if (fr > 0.78 && h < 0.4) {
          ch = C(":");
        } else if (fr > 0.55 && h < 0.45) {
          ch = h < 0.25 ? C(".") : C("'");
        } else if (h < 0.06) {
          ch = C(",");
          fg = SNOW[base - 1]!;
        } else {
          const r2 = noise2(x * 0.12 + y * 0.9, y * 0.7, 85);
          if (r2 > 0.6 && r2 < 0.64) {
            ch = C("~"); // wind ripples
            fg = SNOW[base - 1]!;
          }
        }
        fc[i] = ch;
        ff[i] = fg;
        fb[i] = bg;
      }
    }

    // smoke density splat
    const dens = this.dens;
    dens.fill(0);
    for (let k = 0; k < this.ns; k += 1) {
      const life = this.slife[k]!;
      const age = this.sage[k]!;
      const rad = 0.7 + age * 0.75;
      const a = (1 - age / life) ** 1.2 * (1.7 / (0.6 + rad * 0.5));
      const sx = this.sx[k]!;
      const sy = this.sy[k]!;
      const ry = rad * 0.5;
      const x0 = Math.max(0, Math.floor(sx - rad));
      const x1 = Math.min(W - 1, Math.ceil(sx + rad));
      const y0 = Math.max(0, Math.floor(sy - ry));
      const y1 = Math.min(H - 1, Math.ceil(sy + ry));
      for (let y = y0; y <= y1; y += 1) {
        for (let x = x0; x <= x1; x += 1) {
          const dx = (x + 0.5 - sx) / rad;
          const dy = (y + 0.5 - sy) / ry;
          const q = 1 - dx * dx - dy * dy;
          if (q > 0) dens[y * W + x] = dens[y * W + x]! + q * a;
        }
      }
    }
    for (let i = 0; i < N; i += 1) {
      const d = dens[i]!;
      if (d < 0.14) continue;
      const x = i % W;
      if ((i - x) / W >= this.groundTop[x]!) continue;
      const l = this.layer[i]!;
      if (l === L_CABIN && i >= (this.chimY + 1) * W) continue;
      fc[i] = d < 0.3 ? C(".") : d < 0.6 ? C(":") : d < 1 ? C(";") : C("~");
      ff[i] = SMOKE[Math.min(3, Math.floor(d * 3))]!;
    }

    // flakes and flung clumps, nearest wins per cell
    for (let k = 0; k < this.nf; k += 1) {
      const x = Math.floor(this.fx[k]!);
      const y = Math.floor(this.fy[k]!);
      if (x < 0 || x >= W || y < 0 || y >= H) continue;
      const i = y * W + x;
      const z = this.fz[k]! + 0.01;
      if (z <= this.zb[i]!) continue;
      const l = this.layer[i]!;
      if (y >= this.groundTop[x]!) continue;
      if (z < 0.46 && l >= L_PMID) continue;
      this.zb[i] = z;
      if (this.fk[k] === 1) {
        fc[i] = this.fm[k]! > 0.2 ? C("o") : C("*");
        ff[i] = SNOW[6]!;
      } else if (z < 0.3) {
        fc[i] = C(".");
        ff[i] = FLAKE[0]!;
      } else if (z < 0.7) {
        fc[i] = z < 0.5 ? C("·") : C("+");
        ff[i] = FLAKE[1]!;
      } else {
        fc[i] = C("*");
        ff[i] = FLAKE[2]!;
      }
    }

    for (let i = 0; i < N; i += 1) grid.setCode(i, fc[i]!, ff[i]!, fb[i]!);
  }
}

function makeScene(params: SceneParams): AsciiScene {
  let sim: Sim | null = null;
  const ensure = (grid: AsciiGrid) => {
    if (!sim || sim.W !== grid.cols || sim.H !== grid.rows) {
      sim = new Sim(grid.cols, grid.rows, 0x5eed);
    }
    return sim;
  };
  return {
    init(grid) {
      sim = new Sim(grid.cols, grid.rows, 0x5eed);
    },
    update(grid, _timeMs, dtMs, pointer) {
      const s = ensure(grid);
      s.acc += Math.min(100, Math.max(0, dtMs || 0)) / 1000;
      while (s.acc >= STEP) {
        s.acc -= STEP;
        s.step(params, pointer);
      }
      s.draw(grid, params);
    },
    staticFrame(grid) {
      const s = new Sim(grid.cols, grid.rows, 7);
      for (let k = 0; k < 240; k += 1) s.step(params, null);
      s.draw(grid, params);
    },
  };
}

const aurora: SceneDef = {
  id: "aurora",
  title: "Aurora pines",
  caption:
    "Green and violet aurora curtains ripple over snowy mountains and pine trees while snow falls on a log cabin with a glowing window and smoking chimney.",
  physics: [
    "aurora: three drifting folded ribbons; rays fall off as exp(-2.3h), brighter where folds turn edge-on",
    "flakes relax to a depth-scaled terminal velocity under wind and value-noise turbulence",
    "snowpack is a column heightmap that slumps past the angle of repose (falling-sand rule)",
    "wind creeps drifts downwind; the pack compacts with a 45 s time constant; laden branches unload",
    "chimney smoke: buoyant puffs that slow, widen and fade as wind shear carries them",
  ],
  hint: "hover to gust, press to scoop snow",
  colors: pal.colors,
  fps: 30,
  params: [
    { key: "snowfall", label: "snowfall", min: 0, max: 3, step: 0.1, value: 1 },
    { key: "wind", label: "wind", min: -3, max: 3, step: 0.1, value: 0.8 },
    { key: "aurora", label: "aurora", min: 0, max: 2, step: 0.05, value: 1 },
    { key: "repose", label: "repose°", min: 15, max: 60, step: 1, value: 34 },
  ],
  create: makeScene,
};

export default aurora;

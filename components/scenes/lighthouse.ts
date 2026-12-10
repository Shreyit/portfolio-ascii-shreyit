// Lighthouse: a 1-bit night seascape. Every pixel is either page ink or one
// cream, decided by an 8×8 Bayer threshold fixed to the pixel grid — the
// beam moves, the grid stays. Brightness is the sum of four layers:
//   world (ambient-scaled) + local light pools + the rotating beam.
// Cells carry two square pixels each via ▀ ▄ █.
import type { AsciiGrid } from "@/components/ascii/engine/grid";
import type { AsciiScene, PointerInput } from "@/components/ascii/engine/scene";
import {
  CH,
  SceneColors,
  bayer8,
  clamp,
  fbm,
  hash2,
  noise2,
  rng,
  smoothstep,
} from "./kit";
import type { SceneDef, SceneParams } from "./types";

const palette = new SceneColors();
const CREAM = palette.add("#f1e6c8");

const STEP = 1 / 60; // fixed physics step (s)
const MAX_DT = 0.1; // clamp after a tab switch
const MAX_DROPS = 64;
const MOTES = 48;

// Pixel kinds.
const SKY = 0;
const LAND = 1;
const SEA = 2;
const TOWER = 3;
const MOON = 4; // the moon's unlit disc: hides stars, still takes the beam
// Hard overrides: drawn regardless of light.
const ON = 1;
const OFF = 2;

/** Radial pool of light: 1 at the centre, 0 at radius r. */
const pool = (dx: number, dy: number, r: number) =>
  1 - smoothstep(0, r, Math.sqrt(dx * dx + dy * dy));

class LighthouseScene implements AsciiScene {
  private W = 0;
  private H = 0;
  private hy = 0; // horizon row (pixels)
  private seaRows = 0;
  private s = 1; // geometry scale (pixels per design unit)
  private kind = new Uint8Array(0);
  private hard = new Uint8Array(0);
  private base = new Float32Array(0); // world brightness
  private recv = new Float32Array(0); // how strongly a pixel takes light
  private glow = new Float32Array(0); // static pools: moon + lamp
  private bits = new Uint8Array(0);
  private beamBuf = new Float32Array(0);
  // Sea: one damped 1D wave equation per pixel row, lightly coupled.
  h = new Float32Array(0);
  v = new Float32Array(0);
  private rowK1 = new Float32Array(0);
  private rowK2 = new Float32Array(0);
  private rowPh = new Float32Array(0);
  private rowD = new Float32Array(0);
  private wall = new Uint8Array(0); // land inside sea rows
  // Spray drops and drifting rain motes: x, y, vx, vy.
  private drops = new Float32Array(MAX_DROPS * 4);
  private dropLife = new Float32Array(MAX_DROPS);
  private motes = new Float32Array(MOTES * 2);
  private stars = new Int32Array(0);
  // Landmarks.
  private lx = 0;
  private ly = 0;
  private wx = 0;
  private wy = 0;
  private mx = 0;
  private my = 0;
  private towerX = 0;
  private shoreY = 0;
  // Time.
  t = 0;
  theta = 0;
  private acc = 0;
  private rand = rng(7);
  private wasDown = false;
  private sprayClock = 0;

  constructor(private readonly params: SceneParams) {}

  init(grid: AsciiGrid): void {
    this.build(grid.cols, grid.rows);
  }

  private build(cols: number, rows: number): void {
    const W = cols;
    const H = rows * 2;
    this.W = W;
    this.H = H;
    const s = H / 80;
    this.s = s;
    const hy = Math.round(H * 0.62);
    this.hy = hy;
    this.seaRows = H - hy;
    const n = W * H;
    this.kind = new Uint8Array(n);
    this.hard = new Uint8Array(n);
    this.base = new Float32Array(n);
    this.recv = new Float32Array(n);
    this.glow = new Float32Array(n);
    this.bits = new Uint8Array(n);
    this.beamBuf = new Float32Array(n);
    this.h = new Float32Array(this.seaRows * W);
    this.v = new Float32Array(this.seaRows * W);
    this.wall = new Uint8Array(this.seaRows * W);
    this.rand = rng(7);
    this.t = 0;
    this.theta = 2.75; // pointing left, a little towards us
    this.acc = 0;
    this.dropLife.fill(0);
    this.wasDown = false;

    const { kind, hard, base, recv } = this;
    const R = (v: number) => Math.round(v);
    const at = (x: number, y: number) => y * W + x;
    const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;

    // --- Sky and sea.
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const p = at(x, y);
        if (y < hy) {
          kind[p] = SKY;
          base[p] = 0.09 * smoothstep(hy - 16 * s, hy, y) ** 1.5;
          recv[p] = 0.55;
        } else {
          kind[p] = SEA;
          recv[p] = 1;
        }
      }
    }

    // --- Distant headland on the left: halftone body, crisp lit ridge.
    const headEnd = W * 0.5;
    const headTop = new Int32Array(W).fill(hy);
    for (let x = 0; x < headEnd; x += 1) {
      const shape = smoothstep(headEnd, W * 0.08, x);
      const top = R(
        hy - shape * 10 * s - (fbm(x * 0.08, 1.3, 3, 11) - 0.5) * 4 * s * shape,
      );
      headTop[x] = top;
      for (let y = Math.max(0, top); y < hy; y += 1) {
        const p = at(x, y);
        kind[p] = LAND;
        recv[p] = 0.6;
        // Moonlit from the upper left: brighter near the ridge.
        base[p] = 0.06 + 0.1 * (1 - clamp((y - top) / (5 * s)));
      }
    }
    for (let x = 0; x < headEnd; x += 1) {
      const top = headTop[x]!;
      if (top >= hy) continue;
      // Ridge pixels (plus any step down to the neighbour) are solid.
      const prev = x > 0 ? headTop[x - 1]! : top;
      for (
        let y = top;
        y <= Math.max(top, Math.min(hy - 1, prev - 1));
        y += 1
      ) {
        if (inside(x, y)) hard[at(x, y)] = ON;
      }
    }

    // --- Cliff on the right, standing in the sea.
    const towerX = R(W * 0.77);
    this.towerX = towerX;
    const cliffTop = R(hy - 7 * s);
    const shore = R(hy + 7 * s);
    this.shoreY = shore;
    const x0 = R(W * 0.6);
    const flatL = towerX - 11 * s;
    const flatR = towerX + 10 * s;
    const topY = (x: number) => {
      let y = cliffTop;
      if (x < flatL || x > flatR) {
        y += R((noise2(x * 0.22, 5, 3) - 0.5) * 3 * s);
      }
      if (x > flatR) y -= R(((x - flatR) / W) * 10 * s); // rises to the edge
      y += Math.max(0, x0 + 5 * s - x) * 0.8; // rounded shoulder
      return y;
    };
    const edgeX = (y: number) => {
      const t = clamp((y - cliffTop) / (shore - cliffTop));
      const step = Math.floor((y + 2) / Math.max(2, 3 * s)) % 2; // ledges
      return (
        x0 -
        6 * s * Math.pow(t, 0.8) +
        (noise2(y * 0.45, 9, 4) - 0.5) * 3 * s +
        step * s
      );
    };
    for (let y = 0; y < shore && y < H; y += 1) {
      const ex = edgeX(y);
      for (let x = Math.max(0, Math.floor(ex)); x < W; x += 1) {
        if (y >= topY(x) && x >= ex) {
          kind[at(x, y)] = LAND;
          recv[at(x, y)] = 1;
        }
      }
    }
    // Boulders at the cliff foot.
    const boulders: [number, number, number, number][] = [
      [x0 - 9 * s, shore + 1 * s, 3.4 * s, 2.4 * s],
      [x0 - 2 * s, shore + 2 * s, 2.6 * s, 1.8 * s],
      [x0 + 9 * s, shore + 1.5 * s, 4.5 * s, 2.6 * s],
      [W - 5 * s, shore + 3 * s, 8 * s, 4.5 * s],
    ];
    for (const [bx, by, rx, ry] of boulders) {
      for (let y = Math.floor(by - ry); y <= by; y += 1) {
        for (let x = Math.floor(bx - rx); x <= bx + rx; x += 1) {
          if (!inside(x, y)) continue;
          const q = ((x - bx) / rx) ** 2 + ((y - by) / ry) ** 2;
          if (q <= 1) {
            kind[at(x, y)] = LAND;
            recv[at(x, y)] = 1;
          }
        }
      }
    }
    // Rock: crisp lit rim on top and the moon-facing side, a mid-tone
    // halftone face with darker strata, darker body further in.
    for (let y = 0; y < H; y += 1) {
      for (let x = Math.floor(W * 0.5); x < W; x += 1) {
        const p = at(x, y);
        if (kind[p] !== LAND) continue;
        const leftOpen = x === 0 || kind[p - 1] !== LAND;
        const upOpen = y === 0 || kind[p - W] !== LAND;
        if (upOpen || leftOpen) {
          hard[p] = ON;
          continue;
        }
        let d = 0;
        while (d < 12 * s && kind[p - d - 1] === LAND) d += 1;
        const strata =
          (y + Math.floor(noise2(x * 0.25, y * 0.1, 21) * 5)) % 4 === 0;
        const crack = noise2(x * 0.45, y * 0.45, 33) > 0.7;
        const face = 1 - d / (12 * s);
        base[p] = strata || crack ? 0.07 : 0.27 + 0.13 * face;
      }
    }
    // Grass tufts on the cliff top.
    for (let x = R(x0); x < W; x += 1) {
      const y = R(topY(x)) - 1;
      if (inside(x, y) && kind[at(x, y)] === SKY && hash2(x, 4, 77) < 0.25) {
        hard[at(x, y)] = ON;
      }
    }

    // --- Lighthouse tower: tapered, banded, solid outline.
    const by = R(topY(towerX)) - 1;
    const th = R(24 * s);
    const ty = by - th; // gallery deck row
    const bands = 5;
    const hwB = 7.5 * s;
    const hwT = 5.5 * s;
    for (let y = ty + 1; y <= by; y += 1) {
      const f = (by - y) / th;
      const hw = hwB + (hwT - hwB) * f;
      const band = Math.min(bands - 1, Math.floor(f * bands));
      const dark = band % 2 === 1;
      const xl = Math.floor(towerX + 0.5 - hw);
      const xr = Math.ceil(towerX + 0.5 + hw) - 1;
      for (let x = xl; x <= xr; x += 1) {
        if (!inside(x, y)) continue;
        const p = at(x, y);
        kind[p] = TOWER;
        recv[p] = 1;
        if (x === xl || x === xr) {
          hard[p] = ON; // outline
          continue;
        }
        const u = (x + 0.5 - towerX - 0.5) / hw;
        // Moon-side light, stepped so the cylinder reads at low res.
        const shade = u < 0.25 ? 1.3 : u < 0.65 ? 0.7 : 0.35;
        // Dark bands: a checker halftone, so the column stays whole.
        base[p] = dark ? 0.4 * shade : shade;
        if (dark && (x === xl + 1 || x === xr - 1)) hard[p] = OFF;
      }
    }
    // Lit doorway with a dark frame, plus two stair windows.
    const dw = Math.max(1, R(1.3 * s));
    const dh = R(5 * s);
    for (let y = by - dh - 1; y <= by; y += 1) {
      for (let x = towerX - dw - 1; x <= towerX + dw + 1; x += 1) {
        if (!inside(x, y)) continue;
        const frame = y === by - dh - 1 || Math.abs(x - towerX) === dw + 1;
        hard[at(x, y)] = frame ? OFF : ON;
      }
    }
    this.wx = towerX + 0.5;
    this.wy = by - dh / 2;
    for (const fy of [0.3, 0.7]) {
      const wy = R(by - th * fy - 1);
      for (let y = wy; y < wy + Math.max(2, R(2.4 * s)); y += 1) {
        for (let x = towerX; x <= towerX + (s > 0.9 ? 1 : 0); x += 1) {
          if (inside(x, y)) hard[at(x, y)] = ON;
        }
      }
    }
    // Corbel under the gallery: dark shadow line.
    const galHalf = R(8.5 * s);
    for (let x = towerX - galHalf + 1; x <= towerX + galHalf - 1; x += 1) {
      if (inside(x, ty + 1)) {
        kind[at(x, ty + 1)] = TOWER;
        hard[at(x, ty + 1)] = OFF;
      }
    }
    // Lantern room: dark frame, lit glass panes, domed roof, finial.
    const lw = Math.max(2, R(3.6 * s));
    const lh = Math.max(5, R(9 * s));
    const railY = ty - Math.max(2, R(3 * s));
    for (let y = ty - lh; y < ty; y += 1) {
      for (let x = towerX - lw; x <= towerX + lw; x += 1) {
        if (!inside(x, y)) continue;
        const p = at(x, y);
        kind[p] = TOWER;
        const ox = x - towerX;
        const frame =
          Math.abs(ox) === lw ||
          y === ty - lh ||
          (lw >= 4 && Math.abs(ox) === 2);
        hard[p] = frame ? OFF : ON;
      }
    }
    const roofH = Math.max(2, R(4 * s));
    for (let k = 0; k < roofH; k += 1) {
      const y = ty - lh - 1 - k;
      const half = (lw + 1.5) * Math.sqrt(1 - (k / roofH) ** 2); // dome
      for (let x = R(towerX - half); x <= R(towerX + half); x += 1) {
        if (!inside(x, y)) continue;
        const p = at(x, y);
        kind[p] = TOWER;
        recv[p] = 1;
        const lit =
          x === R(towerX - half) || k === 0 || x < towerX - half * 0.3;
        if (lit || x === R(towerX + half)) hard[p] = ON;
        else base[p] = 0.35;
      }
    }
    for (let k = 1; k <= Math.max(2, R(2.5 * s)); k += 1) {
      const y = ty - lh - roofH - k;
      if (inside(towerX, y)) {
        kind[at(towerX, y)] = TOWER;
        hard[at(towerX, y)] = ON;
      }
    }
    // Gallery deck and railing (posts every other pixel).
    for (let x = towerX - galHalf; x <= towerX + galHalf; x += 1) {
      if (!inside(x, ty)) continue;
      kind[at(x, ty)] = TOWER;
      hard[at(x, ty)] = ON;
      if (inside(x, railY)) {
        kind[at(x, railY)] = TOWER;
        hard[at(x, railY)] = ON;
      }
      const post = (x - towerX + galHalf) % 2 === 0;
      for (let y = railY + 1; y < ty; y += 1) {
        const p = at(x, y);
        if (Math.abs(x - towerX) <= lw) {
          if (post && hard[p] === ON) hard[p] = OFF; // posts read dark on glass
          continue;
        }
        kind[p] = TOWER;
        hard[p] = post ? ON : OFF;
      }
    }
    this.lx = towerX + 0.5;
    this.ly = (ty - lh + railY) / 2;

    // Ink outline: one dark pixel either side of the tower keeps the
    // silhouette crisp against dithered sky and beam.
    for (let y = 0; y < hy; y += 1) {
      for (let x = 1; x < W - 1; x += 1) {
        const p = at(x, y);
        if (kind[p] === TOWER || hard[p]) continue;
        if (kind[p - 1] === TOWER || kind[p + 1] === TOWER) hard[p] = OFF;
      }
    }

    // --- Moon: a crescent with a soft halo.
    this.mx = W * 0.2;
    this.my = H * 0.17;
    const mr = 4.6 * s;
    for (let y = Math.floor(this.my - mr - 1); y <= this.my + mr + 1; y += 1) {
      for (
        let x = Math.floor(this.mx - mr - 1);
        x <= this.mx + mr + 1;
        x += 1
      ) {
        if (!inside(x, y)) continue;
        const dx = x + 0.5 - this.mx;
        const dy = y + 0.5 - this.my;
        if (dx * dx + dy * dy > mr * mr) continue;
        const ex = dx - mr * 0.55;
        const ey = dy + mr * 0.2;
        if (ex * ex + ey * ey < mr * mr * 0.8) {
          kind[at(x, y)] = MOON;
          recv[at(x, y)] = 0;
        } else hard[at(x, y)] = ON;
      }
    }

    // --- Stars, kept clear of the moon and the land.
    const pr = rng(31);
    const nStars = Math.round((W * hy) / 260);
    const list: number[] = [];
    for (let i = 0; i < nStars * 4 && list.length < nStars; i += 1) {
      const x = Math.floor(pr() * W);
      const y = Math.floor(pr() * (hy - 14 * s));
      const p = at(x, y);
      const dm = Math.hypot(x - this.mx, y - this.my);
      if (kind[p] !== SKY || hard[p] || dm < mr * 2.2) continue;
      list.push(p);
    }
    this.stars = Int32Array.from(list);

    // --- Static light pools: moon halo and the lamp's own glow.
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const p = at(x, y);
        this.glow[p] =
          0.32 * pool(x + 0.5 - this.mx, (y + 0.5 - this.my) * 1.0, 18 * s) +
          0.5 * pool(x + 0.5 - this.lx, y + 0.5 - this.ly, 14 * s);
      }
    }

    // --- Sea rows: perspective depth, swell wavenumbers, walls.
    const sr = this.seaRows;
    this.rowK1 = new Float32Array(sr);
    this.rowK2 = new Float32Array(sr);
    this.rowPh = new Float32Array(sr);
    this.rowD = new Float32Array(sr);
    for (let r = 0; r < sr; r += 1) {
      const d = (r + 0.5) / sr; // 0 far .. 1 near
      this.rowD[r] = d;
      this.rowK1[r] = 0.42 / (0.3 + 2.2 * d) / s;
      this.rowK2[r] = 1.1 / (0.3 + 2.2 * d) / s;
      this.rowPh[r] = r * 2.4 + pr() * 1.5;
      for (let x = 0; x < W; x += 1) {
        this.wall[r * W + x] = kind[at(x, hy + r)] === SEA ? 0 : 1;
      }
    }

    // --- Rain motes, scattered through the air.
    for (let i = 0; i < MOTES; i += 1) {
      this.motes[i * 2] = pr() * W;
      this.motes[i * 2 + 1] = pr() * hy;
    }
  }

  /** One fixed physics step: sea, beam rotation, spray, motes. */
  private step(): void {
    const { W, h, v, wall, rowD } = this;
    const sr = this.seaRows;
    const swell = clamp(this.params.swell ?? 1, 0, 3);
    this.t += STEP;
    this.theta += clamp(this.params.beamSpeed ?? 0.7, 0, 4) * STEP;
    if (this.theta > Math.PI * 2) this.theta -= Math.PI * 2;

    // Wind chop: random kicks, stronger on near rows.
    const kicks = Math.round(sr * 0.06 * swell);
    for (let k = 0; k < kicks; k += 1) {
      const r = Math.floor(this.rand() * sr);
      const x = 1 + Math.floor(this.rand() * (W - 2));
      const i = r * W + x;
      if (!wall[i]) v[i] = v[i]! + (this.rand() - 0.5) * 0.5 * (0.3 + rowD[r]!);
    }
    // Wave equation along x (springs between neighbours), weak coupling
    // between rows, gentle restoring force, damping 0.985 per step.
    for (let r = 0; r < sr; r += 1) {
      const c2 = 0.12 + 0.28 * rowD[r]!;
      const row = r * W;
      for (let x = 0; x < W; x += 1) {
        const i = row + x;
        if (wall[i]) {
          v[i] = 0;
          continue;
        }
        const hc = h[i]!;
        const hl = x > 0 && !wall[i - 1] ? h[i - 1]! : hc;
        const hr = x < W - 1 && !wall[i + 1] ? h[i + 1]! : hc;
        const hu = r > 0 && !wall[i - W] ? h[i - W]! : hc;
        const hd = r < sr - 1 && !wall[i + W] ? h[i + W]! : hc;
        const a =
          c2 * (hl + hr - 2 * hc) + 0.03 * (hu + hd - 2 * hc) - 0.004 * hc;
        v[i] = (v[i]! + a) * 0.985;
      }
    }
    for (let i = 0; i < h.length; i += 1) {
      h[i] = clamp(h[i]! + v[i]!, -4, 4);
    }

    // Spray: ballistic drops under gravity.
    const g = 0.06 * this.s;
    for (let i = 0; i < MAX_DROPS; i += 1) {
      if (this.dropLife[i]! <= 0) continue;
      const o = i * 4;
      this.drops[o + 3] = this.drops[o + 3]! + g;
      this.drops[o] = this.drops[o]! + this.drops[o + 2]!;
      this.drops[o + 1] = this.drops[o + 1]! + this.drops[o + 3]!;
      this.dropLife[i] = this.dropLife[i]! - STEP;
      if (this.drops[o + 1]! > this.H) this.dropLife[i] = 0;
    }
    // Rain motes drift down and leeward, wrapping.
    for (let i = 0; i < MOTES; i += 1) {
      let x = this.motes[i * 2]! - 0.12 * this.s;
      let y = this.motes[i * 2 + 1]! + 0.35 * this.s;
      if (y >= this.hy) y -= this.hy;
      if (x < 0) x += W;
      this.motes[i * 2] = x;
      this.motes[i * 2 + 1] = y;
    }
  }

  /** Drop a stone into the sea at pixel (px, py): ring impulse + spray. */
  splash(px: number, py: number, strength = 1): void {
    const r0 = Math.round(py) - this.hy;
    if (r0 < 0 || r0 >= this.seaRows) return;
    const { W, v, wall } = this;
    const rad = 2 + 2 * this.rowD[r0]!;
    for (let r = r0 - 2; r <= r0 + 2; r += 1) {
      if (r < 0 || r >= this.seaRows) continue;
      for (let x = Math.floor(px - rad * 2); x <= px + rad * 2; x += 1) {
        if (x < 0 || x >= W) continue;
        const i = r * W + x;
        if (wall[i]) continue;
        const q = ((x - px) / rad) ** 2 + (r - r0) ** 2 / 2;
        v[i] = v[i]! - 1.4 * strength * Math.exp(-q);
      }
    }
    let spawned = 0;
    for (let i = 0; i < MAX_DROPS && spawned < 12; i += 1) {
      if (this.dropLife[i]! > 0) continue;
      const o = i * 4;
      const a = -Math.PI / 2 + (this.rand() - 0.5) * 1.6;
      const sp = (0.6 + this.rand() * 0.9) * this.s * strength;
      this.drops[o] = px;
      this.drops[o + 1] = py - 1;
      this.drops[o + 2] = Math.cos(a) * sp;
      this.drops[o + 3] = Math.sin(a) * sp * 1.4;
      this.dropLife[i] = 1.5;
      spawned += 1;
    }
  }

  update(grid: AsciiGrid, _t: number, dtMs: number, pointer: PointerInput) {
    if (grid.cols !== this.W || grid.rows * 2 !== this.H) this.init(grid);
    this.acc += Math.min(MAX_DT, Math.max(0, dtMs / 1000));
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.step();
    }
    const px = pointer.x;
    const py = pointer.y * 2;
    if (pointer.down && pointer.active) {
      this.sprayClock -= dtMs / 1000;
      if (!this.wasDown || this.sprayClock <= 0) {
        this.splash(px, py, this.wasDown ? 0.6 : 1);
        this.sprayClock = 0.35;
      }
    }
    this.wasDown = !!pointer.down;
    this.draw(grid, pointer.active ? px : -1e4, py);
  }

  staticFrame(grid: AsciiGrid): void {
    this.build(grid.cols, grid.rows);
    this.theta = 2.55;
    for (let k = 0; k < 360; k += 1) {
      if (k === 320)
        this.splash(this.W * 0.4, this.hy + this.seaRows * 0.75, 0.6);
      this.step();
      this.theta -= clamp(this.params.beamSpeed ?? 0.7, 0, 4) * STEP;
    }
    this.draw(grid, -1e4, 0);
  }

  /** Beam intensity on the air at pixel (x, y). */
  private beamAt(x: number, y: number, c: number, sn: number, s: number) {
    const ac = Math.abs(c);
    const dx = x + 0.5 - this.lx;
    const dy = y + 0.5 - this.ly;
    const along = c >= 0 ? dx : -dx;
    const width = clamp(this.params.beamWidth ?? 7, 1, 30) * (Math.PI / 180);
    let I = 0;
    if (along > 0) {
      // 3D cone about a horizontal axis at angle theta, projected: the
      // screen length is foreshortened by |cos|, vertical spread is not.
      const t = along / Math.max(ac, 0.06);
      const halfw = Math.min(40 * s, 1.1 * s + t * Math.tan(width));
      const q = Math.abs(dy) / halfw;
      const edge = 1 - smoothstep(0.45, 1, q);
      I = edge * Math.exp(-t / (95 * s)) * smoothstep(0, 3 * s, along) * 1.5;
    }
    // Bloom when the lamp faces us.
    const face = smoothstep(0.35, 1, sn);
    if (face > 0) {
      I += face * 1.1 * pool(dx, dy, (5 + 11 * face) * s);
    }
    return I;
  }

  private draw(grid: AsciiGrid, hx: number, hyPtr: number): void {
    const { W, H, hy, s, kind, hard, base, recv, glow, bits, h, beamBuf } =
      this;
    const amb = 1.6 * (1 - clamp(this.params.darkness ?? 0.4, 0, 1));
    const swell = clamp(this.params.swell ?? 1, 0, 3);
    const c = Math.cos(this.theta);
    const sn = Math.sin(this.theta);
    const t = this.t;
    const flick =
      0.8 +
      0.2 * noise2(t * 7, 0.5, 41) -
      0.15 * (noise2(t * 1.3, 2, 9) > 0.8 ? 1 : 0);
    const wr = 8 * s;
    const hr = 10 * s;
    const behind = sn < 0;

    // World-space footprint of the beam on the water (camera at the shore).
    const f = 14 * s;
    const shoreR = this.shoreY - hy + 0.5;
    const tX = (this.towerX + 0.5 - W / 2) / f; // tower lateral, depth 1
    // Basis at the tower: "towards" points at the camera, "side" across.
    const tl = Math.sqrt(tX * tX + 1);
    const towX = -tX / tl;
    const towZ = -1 / tl;
    const bdx = c * -towZ + sn * towX;
    const bdz = c * towX + sn * towZ;
    const width = clamp(this.params.beamWidth ?? 7, 1, 30) * (Math.PI / 180);
    const cosSpread = Math.cos(width * 2.2 + 0.05);

    for (let y = 0; y < H; y += 1) {
      const isSeaRow = y >= hy;
      const r = y - hy;
      let depth = 0;
      let d = 0;
      let k1 = 0;
      let k2 = 0;
      let ph = 0;
      let amp = 0;
      if (isSeaRow) {
        depth = shoreR / (r + 0.5);
        d = this.rowD[r]!;
        k1 = this.rowK1[r]!;
        k2 = this.rowK2[r]!;
        ph = this.rowPh[r]!;
        amp = swell * (0.25 + 0.75 * d);
      }
      for (let x = 0; x < W; x += 1) {
        const p = y * W + x;
        const hd = hard[p]!;
        if (hd === ON) {
          bits[p] = 1;
          continue;
        }
        if (hd === OFF) {
          bits[p] = 0;
          continue;
        }
        const k = kind[p]!;
        // Local pools: lamp + moon (static), window (flickering), pointer.
        let local = glow[p]!;
        const wdx = x + 0.5 - this.wx;
        const wdy = y + 0.5 - this.wy;
        if (wdx < wr && wdx > -wr && wdy < wr && wdy > -wr) {
          local += 0.45 * flick * pool(wdx, wdy, wr);
        }
        const pdx = x + 0.5 - hx;
        const pdy = y + 0.5 - hyPtr;
        if (pdx < hr && pdx > -hr && pdy < hr && pdy > -hr) {
          local += 0.3 * pool(pdx, pdy, hr);
        }
        let v: number;
        if (k === SEA) {
          // Surface: simulated waves + a slow two-component swell.
          const hv =
            h[r * W + x]! +
            amp *
              (0.65 * Math.sin(x * k1 + ph - t * 0.9) +
                0.35 * Math.sin(x * k2 + ph * 1.7 + t * 1.4));
          // Moon glitter path, widening towards us.
          const mp = Math.exp(-(((x + 0.5 - this.mx) / (3 + 10 * d)) ** 2));
          // Beam footprint: angle between the beam and the tower→water ray.
          const wz = depth - 1;
          const wx = ((x + 0.5 - W / 2) / f) * depth - tX;
          const len = Math.sqrt(wx * wx + wz * wz) + 1e-4;
          const cosA = (wx * bdx + wz * bdz) / len;
          const foot =
            smoothstep(cosSpread, 1, cosA) * Math.exp(-len / 6) * 1.6;
          // Crest lines: the surface above a threshold that drops towards
          // the viewer (longer, denser dashes) and wherever light falls.
          const n = hv / (amp + 0.15);
          const thr =
            0.8 - 0.32 * d - 0.4 * mp - 0.5 * Math.min(1, foot) - 0.4 * local;
          v =
            r === 0
              ? 0.55 * amb + mp * 0.6 + foot // the horizon line
              : n > thr
                ? (0.7 + 0.5 * d) * amb + mp * 0.8 + foot * 1.5 + local
                : 0.07 * (1 - d) ** 4 * amb +
                  mp * 0.1 +
                  foot * 0.3 +
                  local * 0.15;
          beamBuf[p] = foot;
        } else {
          let b = this.beamAt(x, y, c, sn, s);
          if (behind && k === TOWER) b = 0; // tower hides the far-side beam
          if (k === MOON) b *= 0.8;
          if (k === LAND) b *= 0.5;
          beamBuf[p] = b;
          v = base[p]! * amb + recv[p]! * (local + b);
        }
        bits[p] = v > bayer8(x, y) ? 1 : 0;
      }
    }

    // Foam where the sea meets rock.
    for (let y = hy; y < H; y += 1) {
      for (let x = 1; x < W - 1; x += 1) {
        const p = y * W + x;
        if (kind[p] !== SEA) continue;
        const touch =
          kind[p + 1] === LAND ||
          kind[p - 1] === LAND ||
          (y > 0 && kind[p - W] === LAND);
        if (!touch) continue;
        const e = Math.abs(this.v[(y - hy) * W + x]!) * 6 + 0.35 * swell;
        if (e + 0.3 * noise2(x * 0.7, t * 2, 3) > bayer8(x, y) * 1.2)
          bits[p] = 1;
      }
    }
    // Stars twinkle; motes show only inside the beam; spray always.
    const tw = Math.floor(t * 3);
    for (let i = 0; i < this.stars.length; i += 1) {
      const p = this.stars[i]!;
      bits[p] = hash2(i, tw, 13) > 0.12 ? 1 : 0;
    }
    for (let i = 0; i < MOTES; i += 1) {
      const x = Math.floor(this.motes[i * 2]!);
      const y = Math.floor(this.motes[i * 2 + 1]!);
      const p = y * W + x;
      if (x >= 0 && x < W && y >= 0 && y < H && beamBuf[p]! > 0.12) {
        bits[p] = 1;
        if (y + 1 < hy && beamBuf[p]! > 0.3) bits[p + W] = 1; // streak
      }
    }
    for (let i = 0; i < MAX_DROPS; i += 1) {
      if (this.dropLife[i]! <= 0) continue;
      const x = Math.floor(this.drops[i * 4]!);
      const y = Math.floor(this.drops[i * 4 + 1]!);
      if (x >= 0 && x < W && y >= 0 && y < H) bits[y * W + x] = 1;
    }

    // Pack pixel pairs into half-block cells.
    const cols = grid.cols;
    for (let cy = 0; cy < grid.rows; cy += 1) {
      const top = cy * 2 * W;
      const bot = top + W;
      for (let x = 0; x < cols; x += 1) {
        const a = bits[top + x]!;
        const b = bits[bot + x]!;
        const code = a ? (b ? CH.full : CH.upper) : b ? CH.lower : CH.space;
        grid.setCode(cy * cols + x, code, CREAM, 0);
      }
    }
  }
}

const lighthouse: SceneDef = {
  id: "lighthouse",
  title: "Lighthouse",
  caption:
    "A striped lighthouse on a rocky cliff sweeps its beam across a night sea under a crescent moon, its doorway lit.",
  physics: [
    "Sea: a damped 1D wave equation per row (springs along x), weak row coupling, wind kicks + two-component swell.",
    "Beam: a cone rotating about the tower axis, projected — foreshortened by |cos θ|, blooming when it faces you, hidden behind the tower.",
    "Water: crest dashes above a threshold that drops toward the viewer, under the moon path and in the beam's world-space footprint.",
    "Light: world·ambient + radial pools + beam, thresholded by a fixed 8×8 Bayer matrix (2 colours).",
  ],
  hint: "click the sea to splash, hover to carry a lantern",
  colors: palette.colors,
  params: [
    {
      key: "beamSpeed",
      label: "beam speed",
      min: 0,
      max: 3,
      step: 0.05,
      value: 0.7,
    },
    {
      key: "darkness",
      label: "darkness",
      min: 0,
      max: 1,
      step: 0.01,
      value: 0.4,
    },
    { key: "swell", label: "swell", min: 0, max: 2.5, step: 0.05, value: 1 },
    {
      key: "beamWidth",
      label: "beam width",
      min: 2,
      max: 20,
      step: 0.5,
      value: 6,
    },
  ],
  fps: 30,
  create: (params) => new LighthouseScene(params),
};

export default lighthouse;

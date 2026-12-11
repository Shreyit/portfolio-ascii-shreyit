// Currents: a chrome ball resting in an op-art field of dense diagonal
// stripes, violet and pale lilac, that turns liquid around and below it.
// Everything is drawn on the braille sub-pixel grid (2×4 dots a cell): each
// dot gets a colour, then each cell takes its most common colour as the
// background and its next one as the braille dots, so the stripes are solid
// bands with sub-cell edges. The stripe phase is domain-warped: straight
// lines up-left, concentric rings near the ball, fingerprint swirls flowing
// down and to the left. A red line runs in from the top-left edge to the
// ball and leaves under it, orange then yellow, riding the ripples. Every
// beat at 125 bpm (locked to the music's audio clock when it plays) sends a
// ring out from the ball and brightens the field a touch.
import type { AsciiGrid } from "@/components/ascii/engine/grid";
import type { AsciiScene, PointerInput } from "@/components/ascii/engine/scene";
import { BPM } from "@/lib/sound/groove";
import { SceneColors, clamp, mixHex, smoothstep } from "./kit";
import type { BeatClock, SceneDef, SceneParams } from "./types";

const pal = new SceneColors();
/** Shade levels per stripe colour: 0..2 shadow, 3 base, 4..5 lit. */
const LV = 6;
const BASE_LV = 3;
const shades = (hex: string, dark: string) => {
  const out: number[] = [];
  for (let l = 0; l < LV; l += 1) {
    const c =
      l < BASE_LV
        ? mixHex(dark, hex, 0.12 + (0.88 * l) / BASE_LV)
        : mixHex(hex, "#ffffff", (l - BASE_LV) * 0.13);
    out.push(pal.add(c));
  }
  return out;
};
const VIO_DEEP = shades("#6b3fa0", "#140a22");
const VIO = shades("#8f5bc8", "#170c28");
const LILAC = shades("#e8d4f0", "#2a1838");
/** Stripe classes in phase order: deep violet, lilac, violet, lilac. */
const STRIPES = [VIO_DEEP, LILAC, VIO, LILAC] as const;
// Chrome: near-black steel → silver → white.
const STEEL = pal.ramp(
  [
    "#07060c",
    "#1d1a29",
    "#3a3650",
    "#625e7c",
    "#8f8ca6",
    "#b9b7cc",
    "#dcdbe8",
    "#f4f3fa",
    "#ffffff",
  ],
  16,
);
// The line: red-pink in, orange then yellow out.
const LINE = pal.ramp(
  ["#ff2a5f", "#ff3d48", "#ff6a2a", "#ff9a1e", "#ffc928", "#ffe866"],
  10,
);
const HUD = pal.add("#c9b6dc");
const HUD_HI = pal.add("#ffffff");
const HUD_BG = pal.add("#2a1a3c");

/** Braille dot bits by (row * 2 + column) inside a cell. */
const BITS = [0x01, 0x08, 0x02, 0x10, 0x04, 0x20, 0x40, 0x80];

const DT = 1 / 60;
/** Stripe angle from vertical; stripes run top-left down to the right. */
const ANGLE = (32 * Math.PI) / 180;
const DIR_X = Math.sin(ANGLE);
const DIR_Y = Math.cos(ANGLE);
/** Normal to the stripes (phase increases along it). */
const NX = Math.cos(ANGLE);
const NY = -Math.sin(ANGLE);
/** How far the pointer can lean the ball sideways (lane units). */
const LANE = 1.4;
const MAX_RIPPLES = 6;
/** Seconds between hover ripples while the pointer moves. */
const HOVER_GAP = 0.28;
/** Liquid tuning: ripple fall-off away from the ball, ripple depth (stripe
 *  periods), ripple wavenumber (per period: 2.6 periods a wave), flow
 *  radius (ball radii), wobble depth (periods), eddy count and twist (rad). */
const PROX_K = 0.35;
const RIPPLE_A = 0.3;
const KR_INV = (Math.PI * 2) / 2.6;
const FLOW_A = 1.15;
const WOBBLE_A = 0.45;
const VORTICES = 8;
const VORTEX_A = 1.9;

/** Ball centre and radius in dots for a W×H dot canvas. */
const layout = (W: number, H: number) => {
  const r = Math.min(H * 0.25, W * 0.2);
  return { x: W * 0.63, y: H * 0.43, r };
};

class Sim {
  cols = 0;
  rows = 0;
  W = 0;
  H = 0;
  t = 0;
  /** Distance the field has flowed along the stripes (dots). */
  travel = 0;
  /** Ball lean, in lane units (−LANE..LANE). */
  bx = 0;
  bvx = 0;
  /** Extra kick from a click, decaying. */
  kickExtra = 0;
  wasDown = false;
  /** Current beat position (beats since bar 1, beat 1). */
  beat = 0;
  /** Ripples: x, y (0..1 of the canvas), age (s), strength; age < 0 unused. */
  rip = new Float32Array(MAX_RIPPLES * 4);
  ripNext = 0;
  hoverWait = 0;
  lastPx = -1;
  lastPy = -1;
  /** Palette index per dot, and whether a dot belongs to the line. */
  pix = new Uint8Array(0);
  pri = new Uint8Array(0);
  /** Stripe phase at cell corners. */
  phase = new Float32Array(0);
  acc = 0;
  lines = 0;
  /** Stripe period in dots. */
  period = 10;

  constructor(cols: number, rows: number) {
    this.resize(cols, rows);
    for (let k = 0; k < MAX_RIPPLES; k += 1) this.rip[k * 4 + 2] = -1;
  }

  resize(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
    this.W = cols * 2;
    this.H = rows * 4;
    this.pix = new Uint8Array(this.W * this.H);
    this.pri = new Uint8Array(this.W * this.H);
    this.phase = new Float32Array((cols + 1) * (rows + 1));
    // Dense: about 25 stripe pairs across a wide band, fewer on a phone.
    this.period = clamp(this.W / 29, 9, 11);
  }

  ripple(x: number, y: number, strength: number) {
    const k = this.ripNext;
    this.ripNext = (k + 1) % MAX_RIPPLES;
    this.rip[k * 4] = x;
    this.rip[k * 4 + 1] = y;
    this.rip[k * 4 + 2] = 0;
    this.rip[k * 4 + 3] = strength;
  }

  step(p: SceneParams, pointer: PointerInput | null) {
    const speed = p.speed ?? 2.4;
    this.t += DT;
    const t = this.t;
    const on = pointer?.active === true;
    // The ball rocks on its own and leans toward the pointer.
    const target = on
      ? clamp((pointer.x / this.cols - 0.5) * 2.2, -1, 1) * LANE
      : LANE * (0.18 * Math.sin(t * 0.37) + 0.08 * Math.sin(t * 0.91 + 1));
    this.bvx += ((target - this.bx) * 10 - this.bvx * 5.5) * DT;
    this.bx += this.bvx * DT;
    this.travel += speed * 2.2 * DT * (1 + 0.6 * this.kickExtra);

    // Hover stirs the liquid: a small ripple wherever the pointer moves.
    this.hoverWait -= DT;
    if (on && pointer.down !== true) {
      const moved =
        Math.abs(pointer.x - this.lastPx) + Math.abs(pointer.y - this.lastPy);
      if (moved > 0.6 && this.hoverWait <= 0) {
        this.ripple(pointer.x / this.cols, pointer.y / this.rows, 0.6);
        this.hoverWait = HOVER_GAP;
      }
      this.lastPx = pointer.x;
      this.lastPy = pointer.y;
    }
    const down = on && pointer.down === true;
    if (down && !this.wasDown) {
      this.kickExtra = 1;
      const b = layout(this.W, this.H);
      this.ripple(this.ballX(b.x, b.r) / this.W, b.y / this.H, 1.4);
    }
    this.wasDown = down;
    this.kickExtra *= Math.exp(-DT * 3.2);
    for (let k = 0; k < MAX_RIPPLES; k += 1) {
      const a = this.rip[k * 4 + 2]!;
      if (a >= 0) this.rip[k * 4 + 2] = a > 5 ? -1 : a + DT;
    }
  }

  ballX(x: number, r: number) {
    return x + (this.bx / LANE) * r * 0.35;
  }

  /** Kick envelope: 1 + decaying pulse after each beat, bigger on bar one. */
  kick(): number {
    const b = this.beat;
    const n = Math.floor(b);
    const env = Math.exp(-(b - n) * 3);
    const down = ((n % 4) + 4) % 4 === 0;
    return 1 + (down ? 0.45 : 0.25) * env + 0.6 * this.kickExtra;
  }

  draw(grid: AsciiGrid, p: SceneParams) {
    const { W, H, cols, rows, pix, pri } = this;
    pri.fill(0);
    const swell = p.swell ?? 1;
    const push = p.push ?? 1;
    const kick = this.kick();
    const pulse = kick - 1; // 0 .. ~1
    const P = this.period;
    const t = this.t;
    const L = layout(W, H);
    const R = L.r;
    // The ball rocks: a small sway and bob, more on the beat.
    const bcx = this.ballX(L.x, R);
    const bcy = L.y - pulse * R * 0.03;
    const invR = 1 / R;
    const invP = 1 / P;
    // Stripes drift slowly sideways; the swirls are carried along the flow.
    const drift = -t * 0.1;
    const beatFrac = this.beat - Math.floor(this.beat);
    // A ring leaves the ball on every beat (radius in ball radii).
    const ringR = 1 + beatFrac * 4.5;
    const ringA = P * 0.5 * (0.35 + pulse) * Math.exp(-beatFrac * 1.6) * swell;
    const lit = pulse > 0.2 ? 1 : 0;
    // Active ripples, unpacked into dot space.
    const rx: number[] = [];
    const ry: number[] = [];
    const rr: number[] = [];
    const ra: number[] = [];
    for (let k = 0; k < MAX_RIPPLES; k += 1) {
      const age = this.rip[k * 4 + 2]!;
      if (age < 0) continue;
      rx.push(this.rip[k * 4]! * W);
      ry.push(this.rip[k * 4 + 1]! * H);
      rr.push(age * R * 2.4);
      ra.push(P * 0.4 * this.rip[k * 4 + 3]! * Math.exp(-age * 0.9) * push);
    }
    const nr = rx.length;
    const amp = swell * (0.9 + 0.2 * pulse);
    // Vortices shed below the ball drift down and to the left, alternating
    // in spin; each fades in and out over its trip so none pops.
    const vx: number[] = [];
    const vy: number[] = [];
    const vs: number[] = [];
    const va: number[] = [];
    const flow = this.travel / (R * 9);
    // Small eddies twist less, so the lines never shear finer than a dot.
    const twist = VORTEX_A * amp * Math.min(1, R / (P * 3.3));
    for (let k = 0; k < VORTICES; k += 1) {
      const u = (k / VORTICES + flow) % 1;
      const life = Math.sin(u * Math.PI);
      // Two lanes of counter-rotating eddies, a vortex street.
      const lane = k & 1;
      const side = lane ? 1 : -1;
      const top = bcy + R * 1.25;
      vx.push(bcx - (bcx + R) * u + R * 0.3 * side);
      vy.push(top + lane * (H - top) * 0.6 + R * 0.3 * u);
      vs.push(R * (0.55 + 0.4 * u));
      va.push(side * twist * life * (k % 3 === 2 ? 0.7 : 1));
    }
    const a2 = (R * FLOW_A) ** 2;
    const kw = (Math.PI * 2) / (P * 7);

    // --- the stripe field --------------------------------------------------
    // The phase is smooth, so it is computed at cell corners only and
    // interpolated across each cell's 2×4 dots.
    const phaseAt = (x: number, y: number) => {
      let px = x;
      let py = y;
      // Twirls: rotate the surface around each vortex by an angle that
      // dies off with distance, curling the lines into fingerprints.
      for (let k = 0; k < VORTICES; k += 1) {
        const dx = px - vx[k]!;
        const dy = py - vy[k]!;
        const s = vs[k]!;
        const d2 = (dx * dx + dy * dy) / (s * s);
        if (d2 > 4) continue;
        const th = va[k]! * Math.exp(-d2);
        const c = Math.cos(th);
        const sn = Math.sin(th);
        px = vx[k]! + dx * c - dy * sn;
        py = vy[k]! + dx * sn + dy * c;
      }
      const dxb = px - bcx;
      const dyb = py - bcy;
      const rd2 = dxb * dxb + dyb * dyb;
      const rd = Math.sqrt(rd2);
      const r = rd * invR;
      // Downstream (below the ball, spreading left) the lines wobble.
      const q = (dyb * 0.8 - dxb * 0.3) * invR;
      const low =
        q > 0 && dyb > 0
          ? smoothstep(0, 1.8, q) * smoothstep(0, R * 1.2, dyb)
          : 0;
      // Ripples: the surface is pushed radially, rings running outward,
      // strongest at the ball, plus the beat's ring.
      const out = r > 1 ? r - 1 : 0;
      const prox = Math.exp(-out * out * PROX_K);
      const wet = prox > low ? prox : low;
      let sw =
        wet * P * RIPPLE_A * amp * Math.sin(rd * KR_INV * invP - t * 2.1);
      const dr = r - ringR;
      if (dr > -0.8 && dr < 0.8) sw += ringA * Math.cos(dr * 1.96) ** 2;
      for (let k = 0; k < nr; k += 1) {
        const ddx = x - rx[k]!;
        const ddy = y - ry[k]!;
        const u = Math.sqrt(ddx * ddx + ddy * ddy) - rr[k]!;
        if (u > -24 && u < 24)
          sw += ra[k]! * Math.exp(-(u * u) / 90) * Math.sin(u * 0.35);
      }
      // Coordinates along the flow (s) and across it (n), around the ball.
      let s = dxb * DIR_X + dyb * DIR_Y;
      let n = dxb * NX + dyb * NY;
      if (rd > 0.01) {
        const k = sw / rd;
        s += k * (dxb * DIR_X + dyb * DIR_Y);
        n += k * (dxb * NX + dyb * NY);
      }
      if (low > 0) {
        n +=
          low *
          amp *
          WOBBLE_A *
          P *
          (Math.sin(s * kw - t * 0.9 + n * 0.02) +
            0.6 * Math.sin(s * kw * 2.3 + n * 0.05 + t * 0.6));
      }
      // Potential flow round a cylinder: streamlines ψ = n·(1 − a²/r²).
      const rn2 = s * s + n * n;
      const psi = rn2 > a2 ? n * (1 - a2 / rn2) : 0;
      return (psi + bcy * NY + bcx * NX) * invP + drift;
    };
    const ph = this.phase;
    const CW = cols + 1;
    for (let cy = 0; cy <= rows; cy += 1)
      for (let cx = 0; cx <= cols; cx += 1)
        ph[cy * CW + cx] = phaseAt(cx * 2, cy * 4);
    for (let cy = 0; cy < rows; cy += 1) {
      for (let cx = 0; cx < cols; cx += 1) {
        const p00 = ph[cy * CW + cx]!;
        const p10 = ph[cy * CW + cx + 1]!;
        const p01 = ph[(cy + 1) * CW + cx]!;
        const p11 = ph[(cy + 1) * CW + cx + 1]!;
        for (let dy = 0; dy < 4; dy += 1) {
          const v = (dy + 0.5) / 4;
          const a0 = p00 + (p01 - p00) * v;
          const a1 = p10 + (p11 - p10) * v;
          const row = (cy * 4 + dy) * W + cx * 2;
          for (let dx = 0; dx < 2; dx += 1) {
            const phase = a0 + (a1 - a0) * (dx * 0.5 + 0.25);
            pix[row + dx] = STRIPES[Math.floor(phase * 2) & 3]![BASE_LV + lit]!;
          }
        }
      }
    }
    this.lines = Math.round((Math.abs(W * NX) + Math.abs(H * NY)) * invP * 2);

    // --- contact shadow ------------------------------------------------------
    // A soft ellipse under the ball, black at its core.
    const shy = bcy + R * 1.0;
    const sy0 = Math.max(0, Math.floor(shy - R * 0.5));
    const sy1 = Math.min(H - 1, Math.ceil(shy + R * 0.5));
    const sx0 = Math.max(0, Math.floor(bcx - R * 1.5));
    const sx1 = Math.min(W - 1, Math.ceil(bcx + R * 1.5));
    for (let y = sy0; y <= sy1; y += 1) {
      const ey = (y + 0.5 - shy) / (R * 0.3);
      for (let x = sx0; x <= sx1; x += 1) {
        const ex = (x + 0.5 - bcx - R * 0.1) / (R * 1.35);
        const d = ex * ex + ey * ey;
        if (d >= 1) continue;
        const i = y * W + x;
        pix[i] = d < 0.5 ? STEEL[0]! : this.darken(pix[i]!, 4);
      }
    }

    // --- the line ------------------------------------------------------------
    // In: from the top-left edge straight to the ball.
    const inX0 = 0;
    const inY0 = H * 0.17;
    const ang = Math.atan2(bcy - inY0, bcx - inX0);
    const thick = Math.max(2, P * 0.34);
    this.line(
      inX0,
      inY0,
      bcx - Math.cos(ang) * R * 0.2,
      bcy - Math.sin(ang) * R * 0.2,
      thick,
      () => LINE[0]!,
      0,
      0,
    );
    // Out: from under the ball to the bottom right, riding the ripples.
    const ox0 = bcx + R * 0.2;
    const oy0 = bcy + R * 0.9;
    const ox1 = W * 0.985;
    const oy1 = H + 4;
    const len = Math.hypot(ox1 - ox0, oy1 - oy0);
    this.line(
      ox0,
      oy0,
      ox1,
      oy1,
      thick,
      (s) =>
        LINE[Math.min(LINE.length - 1, 2 + Math.floor(s * (LINE.length - 2)))]!,
      P * 0.7 * amp,
      len,
    );

    // --- the chrome ball ---------------------------------------------------
    this.ball(bcx, bcy, R, pulse);

    // --- compose cells -----------------------------------------------------
    const ids = [0, 0, 0, 0, 0, 0, 0, 0];
    const cnt = [0, 0, 0, 0, 0, 0, 0, 0];
    for (let cy = 0; cy < rows; cy += 1) {
      for (let cx = 0; cx < cols; cx += 1) {
        const base = cy * 4 * W + cx * 2;
        let n = 0;
        let lineIdx = 0;
        for (let d = 0; d < 8; d += 1) {
          const o = base + (d >> 1) * W + (d & 1);
          const c = pix[o]!;
          if (pri[o]) lineIdx = c;
          let j = 0;
          while (j < n && ids[j] !== c) j += 1;
          if (j === n) {
            ids[n] = c;
            cnt[n] = 1;
            n += 1;
          } else cnt[j]! += 1;
        }
        let a = 0;
        for (let j = 1; j < n; j += 1) if (cnt[j]! > cnt[a]!) a = j;
        const bg = ids[a]!;
        let fg = 0;
        if (lineIdx && lineIdx !== bg) fg = lineIdx;
        else {
          let b = -1;
          for (let j = 0; j < n; j += 1)
            if (j !== a && (b < 0 || cnt[j]! > cnt[b]!)) b = j;
          if (b >= 0) fg = ids[b]!;
        }
        let bits = 0;
        // A lone dot of another colour is noise, not an edge: drop it.
        if (fg && !lineIdx && n === 2 && cnt[a === 0 ? 1 : 0]! < 2) fg = 0;
        if (fg) {
          for (let d = 0; d < 8; d += 1) {
            const o = base + (d >> 1) * W + (d & 1);
            const c = pix[o]!;
            if (c === fg || (c !== bg && !lineIdx)) bits |= BITS[d]!;
          }
        }
        grid.setCode(
          cy * cols + cx,
          bits ? 0x2800 + bits : 32,
          bits ? fg : 0,
          bg,
        );
      }
    }
    this.hud(grid);
  }

  /** A stripe colour `by` shades darker (other colours unchanged). */
  darken(c: number, by: number): number {
    for (const cls of STRIPES) {
      const at = cls.indexOf(c);
      if (at >= 0) return cls[Math.max(0, at - by)]!;
    }
    return c;
  }

  /**
   * A thick line from (x0, y0) to (x1, y1). With `wave` > 0 it is pushed
   * sideways by the liquid's ripples along its length `len`.
   */
  line(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    thick: number,
    color: (s: number) => number,
    wave: number,
    len: number,
  ) {
    const { W, H, pix, pri } = this;
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
    const ux = (x1 - x0) / n;
    const uy = (y1 - y0) / n;
    const vx = -uy / Math.hypot(ux, uy);
    const vy = ux / Math.hypot(ux, uy);
    const h = thick / 2;
    for (let k = 0; k <= n; k += 1) {
      const s = k / n;
      let off = 0;
      if (wave > 0) {
        const d = s * len;
        off =
          wave *
          Math.min(1, s * 4) *
          (Math.sin(d * 0.11 - this.t * 2.2) +
            0.6 * Math.sin(d * 0.047 + 1.3 + this.t * 0.7));
      }
      const cxp = x0 + ux * k + vx * off;
      const cyp = y0 + uy * k + vy * off;
      const c = color(s);
      for (let a = Math.floor(cxp - h); a <= Math.ceil(cxp + h); a += 1) {
        for (let b = Math.floor(cyp - h); b <= Math.ceil(cyp + h); b += 1) {
          if (a < 0 || b < 0 || a >= W || b >= H) continue;
          const ex = a + 0.5 - cxp;
          const ey = b + 0.5 - cyp;
          if (ex * ex + ey * ey > h * h + 0.25) continue;
          const i = b * W + a;
          pix[i] = c;
          pri[i] = 1;
        }
      }
    }
  }

  /** The chrome sphere: a mirror of sky, a dark horizon and the stripes. */
  ball(cx: number, cy: number, r: number, pulse: number) {
    const { W, H, pix, pri } = this;
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(W - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(H - 1, Math.ceil(cy + r));
    // Key light from the upper left, in front.
    const ll = Math.hypot(-0.5, 0.6, 0.62);
    const Lx = -0.5 / ll;
    const Ly = 0.6 / ll;
    const Lz = 0.62 / ll;
    // The ball rolls a little: the reflection tilts and slides with it.
    const tilt = this.bvx * 0.05 + Math.sin(this.t * 0.7) * 0.05;
    const slide = this.bx * 0.6 + this.t * 0.15;
    const n = STEEL.length;
    const up = pulse > 0.3 ? 1 : 0;
    for (let py = y0; py <= y1; py += 1) {
      for (let px = x0; px <= x1; px += 1) {
        const nx = (px + 0.5 - cx) / r;
        const ny = -(py + 0.5 - cy) / r;
        const q = nx * nx + ny * ny;
        if (q >= 1) continue;
        const i = py * W + px;
        pri[i] = 0;
        // A dark outline keeps the silhouette crisp.
        if (q > 0.93) {
          pix[i] = STEEL[2]!;
          continue;
        }
        const nz = Math.sqrt(1 - q);
        const rx = 2 * nz * nx;
        const ry = 2 * nz * ny;
        const rz = 2 * nz * nz - 1;
        // Hard specular highlight.
        let sp = Math.max(0, rx * Lx + ry * Ly + rz * Lz);
        sp *= sp;
        sp *= sp;
        sp *= sp;
        sp *= sp;
        sp *= sp; // ^32
        if (sp > 0.45) {
          pix[i] = STEEL[n - 1]!;
          continue;
        }
        // The reflected horizon: an arc just below the middle that bows
        // down toward the rim, tipping as the ball rocks.
        const hz = ny + 0.08 + 0.22 * nx * nx + tilt * nx;
        let v: number;
        if (hz > 0.07) {
          // Sky: white just over the horizon, silver toward the top.
          v = 0.97 - 0.4 * smoothstep(0.07, 1.3, hz) + sp * 0.6;
          // Grazing rim on the sky side dims a little.
          if (q > 0.8) v -= (q - 0.8) * 1.4;
        } else if (hz > -0.07) {
          // The dark band where the horizon reflects.
          const u = hz / 0.07;
          v = 0.02 + 0.08 * u * u;
        } else {
          // Ground: the stripe field squeezed toward the horizon and bent
          // round the sphere.
          const d = 1 / (0.05 - hz);
          const ph = d * 0.45 + nx * d * 0.25 + slide;
          const band = Math.floor(ph * 2) & 3;
          const dim = (band & 1 ? 3 : 0) + (q < 0.6 ? 1 : 0);
          pix[i] = STRIPES[band]![Math.min(LV - 1, dim + up)]!;
          continue;
        }
        v = clamp(v + 0.04 * pulse);
        pix[i] = STEEL[Math.min(n - 1, Math.round(v * (n - 1)))]!;
      }
    }
  }

  hud(grid: AsciiGrid) {
    const { rows } = this;
    const n = Math.floor(this.beat);
    const bar = Math.floor(n / 4) + 1;
    const beat = (((n % 4) + 4) % 4) + 1;
    const hot = this.beat - n < 0.18;
    // Inside the band's feathered edges (the page fades over the top and
    // bottom fifth, and the caption sits over the lower edge).
    // A narrow band has no room beside the ball: the HUD goes low.
    const top = Math.round(rows * (this.cols < 100 ? 0.66 : 0.22));
    const bottom = Math.round(rows * (this.cols < 100 ? 0.72 : 0.7));
    const hud = ` ${BPM} bpm  bar ${bar}  beat ${beat} `;
    let x = this.cols < 100 ? 2 : this.cols - 2 - hud.length;
    x = this.text(grid, x, top, ` ${BPM} bpm`, HUD);
    x = this.text(grid, x, top, `  bar ${bar}`, HUD);
    this.text(grid, x, top, `  beat ${beat} `, hot ? HUD_HI : HUD);
    this.text(grid, 2, bottom, ` lines ${this.lines} `, HUD);
  }

  text(grid: AsciiGrid, x: number, y: number, s: string, color: number) {
    const { cols, rows } = this;
    if (y < 0 || y >= rows) return x;
    for (let k = 0; k < s.length; k += 1) {
      const cx = x + k;
      if (cx < 0 || cx >= cols) continue;
      grid.setCode(y * cols + cx, s.charCodeAt(k), color, HUD_BG);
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
    "A chrome ball sits in a field of dense violet and lilac diagonal stripes that turn liquid around and below it, rippling into fingerprint swirls, with a red line running into the ball and an orange-yellow line leaving it; rings pulse out on every beat.",
  physics: [
    "Stripes are bands of a phase field: φ = (p·n)/period, n the normal to a line 32° off vertical.",
    "Domain warp: φ += m(p)·w(p − flow·t), m rising near the ball and downstream; near the ball φ bends toward |p − ball|, so the lines curl into rings.",
    "Ripples (each beat, hover, click) add a travelling ring a·e^(−u²/σ²)·sin(ku) to φ, u the distance from its front.",
    "Chrome: mirror ray r = v − 2(v·n)n picks sky, a dark horizon band or the stripes; plus a (r·l)⁶⁴ specular.",
    "Braille cells: the most common dot colour becomes the cell background, the next the dots, so bands stay solid.",
  ],
  hint: "hover to stir, click to kick",
  colors: pal.colors,
  fps: 30,
  clock,
  params: [
    {
      key: "speed",
      label: "flow speed",
      min: 0.5,
      max: 5,
      step: 0.1,
      value: 2.4,
    },
    { key: "swell", label: "swirl", min: 0, max: 2.5, step: 0.05, value: 1 },
    { key: "push", label: "ripples", min: 0, max: 2, step: 0.05, value: 1 },
  ],
  create,
};

export default currents;

/** Exposed for tests. */
export { Sim as CurrentsSim };

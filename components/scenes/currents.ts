// Currents: a small dark chrome ball sitting in a field of fine violet lines,
// like an engraving. Everything is drawn on the braille sub-pixel grid (2×4
// dots a cell) over black: the lines are one dot wide, with dark gaps
// between them. They run from the upper left down to the right, fanning out
// from a vanishing point far above the frame, so they crowd together at the
// top and spread toward the viewer, and they roll gently like terrain. Round
// the ball they part (potential flow round a cylinder), and below it they
// turn liquid: wobbles and a street of small eddies. A thin red line runs in
// from the top-left edge to the ball; an orange-amber one leaves under it.
// Every beat at 125 bpm (locked to the music's audio clock when it plays)
// sends a ring out from the ball and lifts the lines a shade.
import type { AsciiGrid } from "@/components/ascii/engine/grid";
import { EXTRA_BASE } from "@/components/ascii/engine/palette";
import type { AsciiScene, PointerInput } from "@/components/ascii/engine/scene";
import { BPM } from "@/lib/sound/groove";
import { SceneColors, clamp, hash2, smoothstep } from "./kit";
import type { BeatClock, SceneDef, SceneParams } from "./types";

const pal = new SceneColors();
// The lines: deep violet to violet, then lilac for the bright few.
const VIO = pal.ramp(["#25183f", "#40296e", "#5b3a9a", "#8c6ad0"], 9);
const LILAC = pal.ramp(["#ad94de", "#c9b4ee", "#dccdf4"], 3);
/** The same levels warmed by the orange line's glow. */
const WARM = pal.ramp(["#4a2440", "#8a4a6a", "#c0707a", "#e0a080"], 6);
// The ball: dim reflections, a pink-violet rim, a white specular band.
const REFL = pal.ramp(["#1c1530", "#2e2448", "#463a68"], 3);
const RIM = pal.ramp(["#5a3070", "#a0569a", "#d48ac0"], 3);
const SPEC = pal.ramp(["#6c6a80", "#a9a8bc", "#dcdbe8", "#ffffff"], 4);
const RED = pal.add("#e0303a");
const OUT = pal.ramp(["#ff5a24", "#ff8a1e", "#ffb627", "#ffcf4a"], 6);
const HUD = pal.add("#b9a6d4");
const HUD_HI = pal.add("#ffffff");
const HUD_BG = pal.add("#07060c");

/** Perceived brightness per palette index, for picking a cell's dots. */
const LUM = (() => {
  const out = new Float32Array(EXTRA_BASE + pal.colors.length);
  pal.colors.forEach((hex, k) => {
    const v = parseInt(hex.slice(1), 16);
    out[EXTRA_BASE + k] =
      (0.3 * ((v >> 16) & 255) + 0.59 * ((v >> 8) & 255) + 0.11 * (v & 255)) /
      255;
  });
  return out;
})();

/** Braille dot bits by (row * 2 + column) inside a cell. */
const BITS = [0x01, 0x08, 0x02, 0x10, 0x04, 0x20, 0x40, 0x80];
/** Drawing layers, lowest first. */
const FIELD = 1;
const BALL = 2;
const LINE = 3;

const DT = 1 / 60;
/** Added to the line phase so it stays positive. */
const PHASE0 = 1 << 14;
/** How far the pointer can lean the ball sideways (lane units). */
const LANE = 1.4;
const MAX_RIPPLES = 6;
/** Seconds between hover ripples while the pointer moves. */
const HOVER_GAP = 0.28;
/** Liquid tuning: ripple fall-off away from the ball, ripple depth (line
 *  gaps), ripple wavelength (gaps), flow radius (ball radii), wobble depth
 *  (gaps), eddy count and twist (rad). */
const PROX_K = 0.3;
const RIPPLE_A = 0.55;
const KR_INV = (Math.PI * 2) / 3.2;
const FLOW_A = 1.04;
const WOBBLE_A = 0.5;
const VORTICES = 8;
const VORTEX_A = 1.2;

/** Ball centre and radius in dots for a W×H dot canvas. */
const layout = (W: number, H: number) => {
  const r = Math.min(H * 0.125, W * 0.13);
  return { x: W * 0.6, y: H * 0.42, r };
};

/** The vanishing point the lines fan out from, far above and left. */
const vanish = (W: number, H: number) => ({ x: -W * 1.1, y: -H * 2.6 });

class Sim {
  cols = 0;
  rows = 0;
  W = 0;
  H = 0;
  t = 0;
  /** Distance the field has flowed along the lines (dots). */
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
  /** Per dot: line phase, palette index and layer (0 = dark). */
  phi = new Float32Array(0);
  pix = new Uint8Array(0);
  layer = new Uint8Array(0);
  /** Per cell: how much the orange line's glow warms it (0..255). */
  glow = new Uint8Array(0);
  /** Line phase at cell corners. */
  corner = new Float32Array(0);
  /** Eddies this frame: x, y, 1/size², twist. */
  vort = new Float64Array(VORTICES * 4);
  /** Per dot of distance from the ball: ripple push, its reach, the beat
   *  ring; and per dot from the vanishing point, the terrain's sway. */
  radWave = new Float32Array(0);
  radProx = new Float32Array(0);
  radRing = new Float32Array(0);
  swayTab = new Float32Array(0);
  acc = 0;
  /** Gap between lines in dots, mid-frame. */
  gap = 3.4;

  constructor(cols: number, rows: number) {
    this.resize(cols, rows);
    for (let k = 0; k < MAX_RIPPLES; k += 1) this.rip[k * 4 + 2] = -1;
  }

  resize(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
    this.W = cols * 2;
    this.H = rows * 4;
    this.phi = new Float32Array(this.W * this.H);
    this.pix = new Uint8Array(this.W * this.H);
    this.layer = new Uint8Array(this.W * this.H);
    this.glow = new Uint8Array(cols * rows);
    this.corner = new Float32Array((cols + 1) * (rows + 1));
    const far = Math.ceil(Math.hypot(this.W, this.H)) + 2;
    this.radWave = new Float32Array(far);
    this.radProx = new Float32Array(far);
    this.radRing = new Float32Array(far);
    const v = vanish(this.W, this.H);
    this.swayTab = new Float32Array(
      Math.ceil(Math.hypot(this.W * 1.3 - v.x, this.H * 1.3 - v.y)) + 2,
    );
    // Fine lines, a little coarser on a narrow band so they stay apart.
    this.gap = clamp(3.2 + (160 - cols) * 0.006, 3.2, 3.8);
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
    return x + (this.bx / LANE) * r * 0.5;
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
    const { W, H, cols, rows, phi, pix, layer, glow } = this;
    layer.fill(0);
    glow.fill(0);
    const swell = p.swell ?? 1;
    const push = p.push ?? 1;
    const kick = this.kick();
    const pulse = kick - 1; // 0 .. ~1
    const t = this.t;
    const L = layout(W, H);
    const R = L.r;
    const bcx = this.ballX(L.x, R);
    const bcy = L.y - pulse * R * 0.04;
    const invR = 1 / R;

    // The lines fan out from a vanishing point far above and to the left:
    // a line is a ray from it, so the gap grows with distance (perspective).
    const { x: vpx, y: vpy } = vanish(W, H);
    const rc = Math.hypot(W * 0.5 - vpx, H * 0.5 - vpy);
    const G = this.gap;
    /** Rays per radian, so the gap is G dots mid-frame. */
    const K = rc / G;
    // Local frame at the ball: along the lines (d) and across them (m).
    const bdx = bcx - vpx;
    const bdy = bcy - vpy;
    const bd = Math.hypot(bdx, bdy);
    const DX = bdx / bd;
    const DY = bdy / bd;
    const MX = -DY;
    const MY = DX;
    // The gap at the ball, so the liquid is tuned in line gaps.
    const P = (bd / rc) * G;
    const invP = 1 / P;

    const beatFrac = this.beat - Math.floor(this.beat);
    // A ring leaves the ball on every beat (radius in ball radii).
    const ringR = 1 + beatFrac * 5;
    const ringA = P * 0.9 * (0.35 + pulse) * Math.exp(-beatFrac * 1.6) * swell;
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
      rr.push(age * R * 3.5);
      ra.push(P * 0.8 * this.rip[k * 4 + 3]! * Math.exp(-age * 0.9) * push);
    }
    const nr = rx.length;
    const amp = swell * (0.9 + 0.2 * pulse);
    // Eddies shed below the ball drift down and to the right, alternating
    // in spin; each fades in and out over its trip so none pops.
    // Packed as x, y, 1/size², twist; only the ones that twist at all.
    const vt = this.vort;
    let nv = 0;
    const flow = this.travel / (R * 14);
    for (let k = 0; k < VORTICES; k += 1) {
      const u = (k / VORTICES + flow) % 1;
      const life = Math.sin(u * Math.PI);
      const side = k & 1 ? 1 : -1;
      const along = R * (1.6 + u * 7);
      const tw = side * VORTEX_A * amp * life * (k % 3 === 2 ? 0.7 : 1);
      if (Math.abs(tw) < 0.02) continue;
      const vs = R * (0.6 + 0.5 * u);
      vt[nv * 4] = bcx + DX * along + MX * R * 0.9 * side;
      vt[nv * 4 + 1] = bcy + DY * along + MY * R * 0.9 * side;
      vt[nv * 4 + 2] = 1 / (vs * vs);
      vt[nv * 4 + 3] = tw;
      nv += 1;
    }
    const nr9 = 1 / (R * R * 9);
    const kr = KR_INV * invP;
    const ripA = P * RIPPLE_A * amp;
    const a2 = (R * FLOW_A) ** 2;
    const kw = (Math.PI * 2) / (R * 3.6);
    const roll = (Math.PI * 2) / (H * 0.9);
    const drift = t * 0.12;
    // Everything that depends only on the distance from the ball, or from
    // the vanishing point, is tabulated once a frame (per dot of distance)
    // and read back with linear interpolation.
    const { radWave, radProx, radRing, swayTab } = this;
    for (let k = 0; k < radWave.length; k += 1) {
      const r = k * invR;
      const fade = r > 1 ? smoothstep(1, 1.7, r) : 0;
      const out = r > 1 ? r - 1 : 0;
      radWave[k] = fade * ripA * Math.sin(k * kr - t * 2.1);
      radProx[k] = out < 4 ? Math.exp(-out * out * PROX_K) : 0;
      const dr = r - ringR;
      radRing[k] =
        dr > -0.8 && dr < 0.8 ? fade * ringA * Math.cos(dr * 1.96) ** 2 : 0;
    }
    // Rolling terrain: the rays sway sideways in long swells that run
    // toward the viewer, more the nearer they are.
    for (let k = 0; k < swayTab.length; k += 1) {
      swayTab[k] =
        (0.9 * Math.sin(k * roll - t * 0.6) +
          0.45 * Math.sin(k * roll * 2.1 + t * 0.35)) *
        (k / rc);
    }
    const lerpTab = (tab: Float32Array, v: number) => {
      const k = v | 0;
      if (k + 1 >= tab.length) return tab[tab.length - 1]!;
      const a = tab[k]!;
      return a + (tab[k + 1]! - a) * (v - k);
    };

    // --- the line field --------------------------------------------------
    // The phase is smooth, so it is computed at cell corners only and
    // interpolated across each cell's 2×4 dots.
    const phaseAt = (x: number, y: number) => {
      let px = x;
      let py = y;
      // Twirls: rotate the surface round each eddy by an angle that dies
      // off with distance, curling the lines.
      for (let k = 0; k < nv; k += 1) {
        const ox = vt[k * 4]!;
        const oy = vt[k * 4 + 1]!;
        const dx = px - ox;
        const dy = py - oy;
        const d2 = (dx * dx + dy * dy) * vt[k * 4 + 2]!;
        if (d2 > 2.6) continue;
        // A smooth bump that reaches zero at the edge: (1 − d²/2.6)³.
        const f = 1 - d2 * (1 / 2.6);
        const th = vt[k * 4 + 3]! * f * f * f;
        const c = Math.cos(th);
        const sn = Math.sin(th);
        px = ox + dx * c - dy * sn;
        py = oy + dx * sn + dy * c;
      }
      const dxb = px - bcx;
      const dyb = py - bcy;
      const rd = Math.sqrt(dxb * dxb + dyb * dyb);
      let s = dxb * DX + dyb * DY;
      let n = dxb * MX + dyb * MY;
      // Downstream (below and right of the ball) the lines go liquid.
      const nn = n * n * nr9;
      const low =
        s > 0 && nn < 5 ? smoothstep(0, R * 1.5, s) * Math.exp(-nn) : 0;
      // Ripples push the surface radially: rings running outward from the
      // ball (faded out at it, so none is shoved inside), plus the beat's
      // ring and any stirred by the pointer.
      const prox = lerpTab(radProx, rd);
      let sw =
        (prox > low ? prox : low) * lerpTab(radWave, rd) + lerpTab(radRing, rd);
      for (let k = 0; k < nr; k += 1) {
        const ddx = x - rx[k]!;
        const ddy = y - ry[k]!;
        const u = Math.sqrt(ddx * ddx + ddy * ddy) - rr[k]!;
        if (u > -24 && u < 24)
          sw += ra[k]! * Math.exp(-(u * u) / 90) * Math.sin(u * 0.35);
      }
      if (sw !== 0 && rd > R) {
        const q = sw / rd;
        s += q * s;
        n += q * n;
      }
      if (low > 0.01) {
        n +=
          low *
          amp *
          WOBBLE_A *
          P *
          (Math.sin(s * kw - t * 1.1 + n * 0.03) +
            0.6 * Math.sin(s * kw * 2.3 + n * 0.06 + t * 0.7));
      }
      // Potential flow round a cylinder: streamlines ψ = n·(1 − a²/r²).
      const rn2 = s * s + n * n;
      const psi = rn2 > a2 ? n * (1 - a2 / rn2) : 0;
      // Back to the screen, then to the fan of rays.
      const gx = bcx + s * DX + psi * MX - vpx;
      const gy = bcy + s * DY + psi * MY - vpy;
      const rad = Math.sqrt(gx * gx + gy * gy);
      // Offset so the phase stays positive (cheap integer floors).
      return PHASE0 - Math.atan2(gx, gy) * K + lerpTab(swayTab, rad) + drift;
    };
    const cp = this.corner;
    const CW = cols + 1;
    for (let cy = 0; cy <= rows; cy += 1)
      for (let cx = 0; cx <= cols; cx += 1)
        cp[cy * CW + cx] = phaseAt(cx * 2, cy * 4);
    for (let cy = 0; cy < rows; cy += 1) {
      for (let cx = 0; cx < cols; cx += 1) {
        const p00 = cp[cy * CW + cx]!;
        const p10 = cp[cy * CW + cx + 1]!;
        const p01 = cp[(cy + 1) * CW + cx]!;
        const p11 = cp[(cy + 1) * CW + cx + 1]!;
        for (let dy = 0; dy < 4; dy += 1) {
          const v = (dy + 0.5) / 4;
          const a0 = p00 + (p01 - p00) * v;
          const a1 = p10 + (p11 - p10) * v;
          const row = (cy * 4 + dy) * W + cx * 2;
          phi[row] = a0 + (a1 - a0) * 0.25;
          phi[row + 1] = a0 + (a1 - a0) * 0.75;
        }
      }
    }
    // A dot is on a line where the phase crosses a whole number between it
    // and its neighbour along the steeper direction: one dot wide.
    const lift = pulse > 0.18 ? 1 : 0;
    const shimmer = t * 0.14;
    const ballR = R + 0.6;
    for (let y = 0; y < H; y += 1) {
      // Farther lines (the top) are dimmer.
      const depth = Math.round(1.6 * (1 - y / H));
      const dyb = y + 0.5 - bcy;
      // The ball's span on this row, left dark for it.
      let in0 = W;
      let in1 = -1;
      if (Math.abs(dyb) < ballR) {
        const half = Math.sqrt(ballR * ballR - dyb * dyb);
        in0 = Math.ceil(bcx - half - 0.5);
        in1 = Math.floor(bcx + half - 0.5);
      }
      const row = y * W;
      const down = y + 1 < H ? W : -W;
      for (let x = 0; x < W; x += 1) {
        if (x >= in0 && x <= in1) continue;
        const i = row + x;
        const a = phi[i]!;
        const hx = x + 1 < W ? phi[i + 1]! - a : a - phi[i - 1]!;
        const hy = down > 0 ? phi[i + W]! - a : a - phi[i + down]!;
        const step = (hx < 0 ? -hx : hx) > (hy < 0 ? -hy : hy) ? hx : hy;
        const fa = a | 0;
        if (fa === ((a + step) | 0)) continue;
        const line = step > 0 ? fa + 1 : fa;
        // Each line has its own shade; a few are bright lilac, and a slow
        // glint runs along others.
        const h = hash2(line, 7, 3);
        layer[i] = FIELD;
        const g = line * 0.618 + (x + y) * 0.0056 - shimmer;
        if (h > 0.94 || g - Math.floor(g) < 0.04) {
          pix[i] = LILAC[Math.min(2, (h > 0.975 ? 1 : 0) + lift)]!;
        } else {
          const lv = 3 + ((h * 6) | 0) - depth + lift;
          pix[i] = VIO[lv < 0 ? 0 : lv > 8 ? 8 : lv]!;
        }
      }
    }

    // --- the lines in and out ---------------------------------------------
    // In: from the top-left edge straight to the ball, a little sag.
    const inY0 = H * 0.06;
    const ang = Math.atan2(bcy - inY0, bcx);
    this.line(
      0,
      inY0,
      bcx - Math.cos(ang) * R,
      bcy - Math.sin(ang) * R,
      () => RED,
      0,
      false,
    );
    // Out: from under the ball, down and to the right, riding the wobbles.
    const ox0 = bcx + R * 0.25;
    const oy0 = bcy + R * 0.97;
    this.line(
      ox0,
      oy0,
      Math.min(W - 2, ox0 + (H - oy0) * 0.75),
      H + 2,
      (s) => OUT[Math.min(OUT.length - 1, Math.floor(s * OUT.length))]!,
      P * 1.3 * amp,
      true,
    );

    // --- the chrome ball ---------------------------------------------------
    this.ball(bcx, bcy, R, pulse);

    // --- compose cells -----------------------------------------------------
    for (let cy = 0; cy < rows; cy += 1) {
      for (let cx = 0; cx < cols; cx += 1) {
        const base = cy * 4 * W + cx * 2;
        let top = 0;
        let fg = 0;
        let best = -1;
        for (let d = 0; d < 8; d += 1) {
          const o = base + (d >> 1) * W + (d & 1);
          const l = layer[o]!;
          if (l < top) continue;
          const lum = LUM[pix[o]!]!;
          if (l > top || lum > best) {
            top = l;
            best = lum;
            fg = pix[o]!;
          }
        }
        let bits = 0;
        if (top) {
          // The ball keeps only its bright dots where it has them; the
          // field and the lines keep every dot of their own layer.
          const min = top === BALL ? best * 0.5 : 0;
          for (let d = 0; d < 8; d += 1) {
            const o = base + (d >> 1) * W + (d & 1);
            if (layer[o] === top && LUM[pix[o]!]! >= min) bits |= BITS[d]!;
          }
        }
        const ci = cy * cols + cx;
        // The orange line's glow warms the violet lines beside it.
        if (top === FIELD && glow[ci]) {
          const lv = Math.round((LUM[fg]! - 0.1) * 7);
          fg = WARM[clamp(lv, 0, WARM.length - 1)]!;
        }
        grid.setCode(ci, bits ? 0x2800 + bits : 32, bits ? fg : 0, 0);
      }
    }
    this.hud(grid);
  }

  /** Marks a dot on a layer, unless something higher is already there. */
  dot(x: number, y: number, c: number, l: number) {
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return;
    const i = y * this.W + x;
    if (this.layer[i]! > l) return;
    this.layer[i] = l;
    this.pix[i] = c;
  }

  /**
   * A one-dot line from (x0, y0) to (x1, y1). With `wave` > 0 it is pushed
   * sideways by the liquid's wobbles; with `warm` it lights up the cells
   * beside it.
   */
  line(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    color: (s: number) => number,
    wave: number,
    warm: boolean,
  ) {
    const { cols, rows, glow } = this;
    const len = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.ceil(len * 2);
    const ux = (x1 - x0) / len;
    const uy = (y1 - y0) / len;
    for (let k = 0; k <= n; k += 1) {
      const s = k / n;
      let off = 0;
      if (wave > 0) {
        const d = s * len;
        off =
          wave *
          Math.min(1, s * 3) *
          (Math.sin(d * 0.12 - this.t * 2.2) +
            0.5 * Math.sin(d * 0.05 + 1.3 + this.t * 0.7));
      }
      const px = x0 + (x1 - x0) * s - uy * off;
      const py = y0 + (y1 - y0) * s + ux * off;
      const ix = Math.floor(px);
      const iy = Math.floor(py);
      this.dot(ix, iy, color(s), LINE);
      if (!warm) continue;
      const gx = ix >> 1;
      const gy = iy >> 2;
      for (let a = gx - 1; a <= gx + 1; a += 1)
        for (let b = gy - 1; b <= gy + 1; b += 1)
          if (a >= 0 && b >= 0 && a < cols && b < rows) glow[b * cols + a] = 1;
    }
  }

  /**
   * The chrome ball, dark: it mirrors a black sky, so most of it is black.
   * A white band of window light crosses its upper half, the violet lines
   * show faintly in its lower half, and a pink-violet rim catches the field.
   */
  ball(cx: number, cy: number, r: number, pulse: number) {
    const { W, H } = this;
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(W - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(H - 1, Math.ceil(cy + r));
    // The ball rolls a little: the reflections tilt and slide with it.
    const tilt = this.bvx * 0.05 + Math.sin(this.t * 0.7) * 0.06;
    const slide = this.bx * 0.6 + this.t * 0.4;
    const up = pulse > 0.3 ? 1 : 0;
    for (let py = y0; py <= y1; py += 1) {
      for (let px = x0; px <= x1; px += 1) {
        const nx = (px + 0.5 - cx) / r;
        const ny = -(py + 0.5 - cy) / r;
        const q = nx * nx + ny * ny;
        if (q >= 1) continue;
        const i = py * W + px;
        this.layer[i] = 0;
        // The rim: a thin pink-violet ring, brightest low and to the right
        // where it faces the lit field.
        if (q > 0.84) {
          const face = 0.5 + 0.5 * (nx * 0.5 - ny * 0.85);
          const lv = Math.floor(face * 2.99);
          if (lv > 0 || (px + py) % 2 === 0) this.dot(px, py, RIM[lv]!, BALL);
          continue;
        }
        // Window light: a band across the upper half, bowed like the
        // horizon it mirrors and tipping as the ball rocks.
        const band = ny + 0.55 * nx * nx + tilt * nx;
        if (band > 0.34 && band < 0.56) {
          const e =
            (Math.min(band - 0.34, 0.56 - band) / 0.11) * (1.15 - nx * nx);
          const lv = Math.min(3, Math.floor(e * 4) + up);
          if (lv > 0 || (px + py) % 2 === 0) this.dot(px, py, SPEC[lv]!, BALL);
          continue;
        }
        // Lower half: the field's lines, squeezed toward the horizon.
        if (ny < -0.12) {
          const d = 1 / (0.1 - ny);
          const ph = d * 1.6 + nx * d * 1.1 + slide;
          if (ph - Math.floor(ph) < 0.22) {
            const lv = q > 0.5 ? 1 : ny < -0.5 ? 2 : 0;
            this.dot(px, py, REFL[lv]!, BALL);
          }
        }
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
    // bottom fifth). A narrow band has no room beside the ball: it goes low.
    const narrow = this.cols < 100;
    const y = Math.round(rows * (narrow ? 0.72 : 0.24));
    const hud = ` ${BPM} bpm  bar ${bar}  beat ${beat} `;
    let x = narrow ? 2 : this.cols - 2 - hud.length;
    x = this.text(grid, x, y, ` ${BPM} bpm`, HUD);
    x = this.text(grid, x, y, `  bar ${bar}`, HUD);
    this.text(grid, x, y, `  beat ${beat} `, hot ? HUD_HI : HUD);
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
    "A small dark chrome ball sits in a field of fine violet lines, like an engraving on black, that fan out toward the viewer, part around the ball and wobble like liquid below it, with a thin red line running into the ball and an orange line leaving it; rings pulse out on every beat.",
  physics: [
    "Lines are level sets of a phase φ = K·atan2(p − v) + sway: rays from a vanishing point v far above, so they spread toward the viewer.",
    "Round the ball the plane is warped by potential flow past a cylinder: streamlines ψ = n·(1 − a²/r²).",
    "Below it the lines wobble and a street of small eddies twists them, each a rotation e^(−d²/s²) about a drifting centre.",
    "Ripples (each beat, hover, click) push the plane radially by a·e^(−u²/σ²)·sin(ku), u the distance from the ring's front.",
    "A dot is lit where φ crosses a whole number between it and its neighbour: lines one braille dot wide.",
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

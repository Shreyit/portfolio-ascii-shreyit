// Sun crow: a crow glides toward a huge low sun over fogged ridges. The crow
// is a point-mass glider (lift ∝ v², drag ∝ v², gravity) with flapping
// thrust on each downstroke and an angle-of-attack autopilot; its silhouette
// is rasterised from capsules every frame at quadrant-block resolution. The
// world is lit by one luminance field mapped onto density glyphs.
import type { AsciiGrid } from "@/components/ascii/engine/grid";
import type { AsciiScene, PointerInput } from "@/components/ascii/engine/scene";
import {
  CH,
  SceneColors,
  bayer8,
  clamp,
  fbm,
  fract,
  hash2,
  lerp,
  noise2,
  pick,
  rng,
  smoothstep,
} from "./kit";
import type { SceneDef, SceneParams } from "./types";

const pal = new SceneColors();
// One tinted hue: ink → ember → amber → pale gold → cream.
const FG = pal.ramp(
  [
    "#120907",
    "#2c130b",
    "#5a2311",
    "#8e3815",
    "#c4561c",
    "#e3812b",
    "#f0a845",
    "#f6c96e",
    "#fbe3a4",
    "#fff5dc",
  ],
  30,
);
// Dim backing glow (sky body); characters stay brighter than their bg.
const BG = pal.ramp(
  ["#070404", "#170a06", "#2c120a", "#4a1d0d", "#6e2c12", "#963f17", "#c05a1e"],
  16,
);
const INK = pal.add("#050302");

const SKY_RAMP = " ..-:=+*";
const ROCK_RAMP = "  ..::;;+=";
const QUAD = [
  32, 0x2598, 0x259d, 0x2580, 0x2596, 0x258c, 0x259e, 0x259b, 0x2597, 0x259a,
  0x2590, 0x259c, 0x2584, 0x2599, 0x259f, 0x2588,
];

// Glider constants (world units: rows / s).
const G = 9.8;
const V0 = 10; // trim airspeed
const KL = G / (V0 * V0); // lift coefficient so lift = weight at V0
const KD = KL / 7.5; // glide ratio ≈ 7.5
const DT = 1 / 60;
const LAYERS = 4;
const L_BASE = [0.62, 0.71, 0.81, 0.93];
const L_AMP = [0.13, 0.17, 0.2, 0.2];
const L_FREQ = [0.05, 0.065, 0.085, 0.11];
const L_PAR = [0.08, 0.2, 0.45, 1];
const L_DIST = [2.2, 0.9, 0.4, 0.1];
const NB = 9; // distant birds
const MAXCAP = 32;

class Sim {
  cols = 0;
  rows = 0;
  S = 1;
  t = 0;
  r = rng(1);
  // crow flight state (air frame)
  alt = 0;
  vx = V0;
  vy = 0;
  pitch = 0;
  phase = 0.2;
  flapW = 0;
  flapping = false;
  flapsLeft = 0;
  down = 0; // current downstroke envelope 0..1
  wind = 0;
  camAlt = 0;
  worldX = 0;
  cloudX = 0;
  sx = 0; // crow screen x (cells)
  sy = 0; // crow screen y (cells)
  target = 0;
  // birds (screen cells)
  bx = new Float32Array(NB);
  by = new Float32Array(NB);
  bvx = new Float32Array(NB);
  bvy = new Float32Array(NB);
  bph = new Float32Array(NB);
  // per-frame buffers
  ridge = new Float32Array(0);
  lum = new Float32Array(0);
  code = new Uint16Array(0);
  col = new Uint8Array(0);
  bgc = new Uint8Array(0);
  cm = new Uint8Array(0); // crow coverage per cell (0 = none)
  caps = new Float32Array(MAXCAP * 6);
  box = new Float32Array(MAXCAP * 4); // capsule bboxes (x0, y0, x1, y1)
  cand = new Uint8Array(MAXCAP); // capsules overlapping the current cell
  ncand = 0;
  ncap = 0;
  acc = 0;

  constructor(cols: number, rows: number, seed: number) {
    this.resize(cols, rows);
    this.r = rng(seed);
    this.worldX = seed * 37;
    for (let i = 0; i < NB; i += 1) {
      this.bx[i] = cols * (0.7 + this.r() * 0.16);
      this.by[i] = rows * (0.18 + this.r() * 0.12);
      this.bvx[i] = 0.4 * (this.r() - 0.5);
      this.bvy[i] = 0.4 * (this.r() - 0.5);
      this.bph[i] = this.r();
    }
    this.sx = cols * 0.3;
    this.sy = rows * 0.45;
  }

  resize(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
    this.S = 1.35 * clamp(Math.min(rows / 40, cols / 120), 0.65, 1.2);
    this.ridge = new Float32Array(LAYERS * cols);
    const n = cols * rows;
    this.lum = new Float32Array(n);
    this.code = new Uint16Array(n);
    this.col = new Uint8Array(n);
    this.bgc = new Uint8Array(n);
    this.cm = new Uint8Array(n);
  }

  /** Steady-state screen offset of the crow is half its altitude (camera follows the rest). */
  altFromScreen(py: number) {
    return clamp((2 * (this.rows * 0.46 - py)) / this.S, -14, 14);
  }

  step(p: SceneParams, ptr: PointerInput | null) {
    const dt = DT;
    this.t += dt;
    const t = this.t;
    const strength = clamp(p.flap ?? 1, 0.2, 3);
    // Gusty headwind: a change in wind changes airspeed instantly (ground
    // velocity is conserved), so gusts make the crow balloon.
    const wBase = p.wind ?? 2.5;
    const gust = (noise2(t * 0.6, 3.1, 9) - 0.5) * 2;
    const w = wBase + gust * (0.5 + Math.abs(wBase) * 0.3);
    if (t > dt * 1.5) this.vx += w - this.wind;
    this.wind = w;

    // Target altitude: pointer, else a slow wander.
    const pressed = !!(ptr && ptr.active && ptr.down);
    this.target =
      ptr && ptr.active
        ? this.altFromScreen(ptr.y)
        : 5 * Math.sin(t * 0.12) + 3 * Math.sin(t * 0.31 + 1.3);
    const e = this.target - this.alt;
    const V = Math.max(2, Math.hypot(this.vx, this.vy));

    // Flap/glide controller with hysteresis: bouts of flaps, long glides.
    if (!this.flapping && (e > 2.2 || V < 7.2 || pressed || this.alt < -15)) {
      this.flapping = true;
      this.flapsLeft = 3 + Math.floor(this.r() * 4);
    }
    const freq = 2.1 * (pressed ? 1.3 : 1);
    if (this.flapW > 0.01 || this.flapping) {
      const prev = this.phase;
      this.phase = fract(this.phase + freq * dt);
      if (this.phase < prev && this.flapping) {
        this.flapsLeft -= 1;
        if (this.flapsLeft <= 0 && !pressed) {
          if (e > 1.2 || V < 7.5) this.flapsLeft = 2;
          else this.flapping = false;
        }
      }
    }
    this.flapW = clamp(this.flapW + (this.flapping ? 5 : -2.5) * dt);

    // Asymmetric stroke: downstroke is 40 % of the cycle.
    const ph = this.phase;
    const down = ph < 0.4 ? Math.sin((Math.PI * ph) / 0.4) : 0;
    const up = ph >= 0.4 ? Math.sin((Math.PI * (ph - 0.4)) / 0.6) : 0;
    this.down = down;

    // Angle-of-attack autopilot: more lift to climb, less to dive; vy term damps the phugoid.
    const cl = 1 + clamp(0.045 * e - 0.11 * this.vy, -0.6, 0.45);
    const L = KL * cl * V * V;
    const D = KD * (1 + 0.6 * (cl - 1) * (cl - 1)) * V * V;
    const ux = this.vx / V;
    const uy = this.vy / V;
    let ax = -uy * L - ux * D;
    let ay = ux * L - uy * D - G;
    const fw = this.flapW * strength * (pressed ? 1.35 : 1);
    ax += 6.5 * down * fw; // thrust
    ay += 11 * down * fw - 2.2 * up * fw; // downstroke lift impulse, upstroke loss
    ay += gust * (0.6 + Math.abs(wBase) * 0.25); // vertical turbulence
    this.vx = clamp(this.vx + ax * dt, 3, 24);
    this.vy = clamp(this.vy + ay * dt, -14, 14);
    this.alt += this.vy * dt;
    if (this.alt > 16) this.vy -= (this.alt - 16) * 4 * dt;

    // Body pitch follows the flight path.
    const pt = clamp(Math.atan2(this.vy, this.vx) * 1.2, -0.5, 0.5);
    this.pitch += (pt - this.pitch) * Math.min(1, dt * 4);

    // Camera follows half the altitude with lag; world scrolls at ground speed.
    this.camAlt += (0.5 * this.alt - this.camAlt) * Math.min(1, dt * 0.9);
    const gs = this.vx - w;
    this.worldX += gs * dt * 0.9;
    this.cloudX += (gs + w) * dt * 0.25; // clouds ride the air
    const tx =
      this.cols * 0.34 + (this.vx - V0) * 0.9 * this.S + 3 * Math.sin(t * 0.09);
    this.sx += (tx - this.sx) * Math.min(1, dt * 1.5);
    this.sy =
      this.rows * 0.46 -
      (this.alt - this.camAlt) * this.S +
      0.8 * Math.sin(t * 0.37 + 1);

    this.stepBirds(dt);
  }

  stepBirds(dt: number) {
    const cx = this.cols * (0.74 + 0.06 * Math.sin(this.t * 0.07));
    const cy = this.rows * (0.24 + 0.05 * Math.sin(this.t * 0.11 + 2));
    for (let i = 0; i < NB; i += 1) {
      let sepx = 0;
      let sepy = 0;
      let alx = 0;
      let aly = 0;
      let cox = 0;
      let coy = 0;
      let n = 0;
      for (let j = 0; j < NB; j += 1) {
        if (j === i) continue;
        const dx = this.bx[j]! - this.bx[i]!;
        const dy = (this.by[j]! - this.by[i]!) * 2;
        const d2 = dx * dx + dy * dy;
        if (d2 < 100) {
          n += 1;
          alx += this.bvx[j]!;
          aly += this.bvy[j]!;
          cox += dx;
          coy += dy;
          if (d2 < 9) {
            sepx -= dx / (d2 + 0.5);
            sepy -= dy / (d2 + 0.5);
          }
        }
      }
      let fx = sepx * 1.2 + (cx - this.bx[i]!) * 0.02;
      let fy = sepy * 0.6 + (cy - this.by[i]!) * 0.04;
      if (n > 0) {
        fx += (alx / n - this.bvx[i]!) * 0.5 + (cox / n) * 0.03;
        fy += (aly / n - this.bvy[i]!) * 0.5 + (coy / n) * 0.015;
      }
      let vx = this.bvx[i]! + fx * dt;
      let vy = this.bvy[i]! + fy * dt;
      const sp = Math.hypot(vx, vy * 2);
      if (sp > 1.6) {
        vx *= 1.6 / sp;
        vy *= 1.6 / sp;
      }
      this.bvx[i] = vx;
      this.bvy[i] = vy;
      this.bx[i] = this.bx[i]! + vx * dt;
      this.by[i] = this.by[i]! + vy * dt;
      this.bph[i] = fract(this.bph[i]! + dt * (2.6 + i * 0.13));
    }
  }

  // ---- crow geometry: capsules (ax, ay, bx, by, ra, rb) in square units ----
  cap(ax: number, ay: number, bx: number, by: number, ra: number, rb: number) {
    if (this.ncap >= MAXCAP) return;
    const s = this.S;
    const c = Math.cos(this.pitch);
    const sn = Math.sin(this.pitch);
    // rotate (nose up = counter-clockwise on screen, y down) then place
    const ox = this.sx;
    const oy = this.sy * 2;
    const o = this.ncap * 6;
    this.caps[o] = ox + (ax * c + ay * sn) * s;
    this.caps[o + 1] = oy + (-ax * sn + ay * c) * s;
    this.caps[o + 2] = ox + (bx * c + by * sn) * s;
    this.caps[o + 3] = oy + (-bx * sn + by * c) * s;
    this.caps[o + 4] = ra * s;
    this.caps[o + 5] = rb * s;
    const r = Math.max(ra, rb) * s;
    const b = this.ncap * 4;
    this.box[b] = Math.min(this.caps[o]!, this.caps[o + 2]!) - r;
    this.box[b + 1] = Math.min(this.caps[o + 1]!, this.caps[o + 3]!) - r;
    this.box[b + 2] = Math.max(this.caps[o]!, this.caps[o + 2]!) + r;
    this.box[b + 3] = Math.max(this.caps[o + 1]!, this.caps[o + 3]!) + r;
    this.ncap += 1;
  }

  wing(near: boolean, th: number, fold: number, tuck: number) {
    const k = near ? 0.5 : -0.5; // depth → screen y (seen from a little above)
    const zx = near ? -0.2 : -0.12; // depth → screen x (yaw: wings read swept back)
    const sxs = 0.9;
    const sys = -0.9;
    const La = 6.6 * (1 - 0.15 * tuck);
    const Lh = 9.2 * (1 - 0.3 * tuck);
    const ca = Math.cos(th);
    const sa = Math.sin(th);
    const wx = sxs + (-0.05 + zx * ca) * La;
    const wy = sys + (-sa + k * ca) * La;
    const th2 = th + fold;
    const ch = Math.cos(th2);
    const sh = Math.sin(th2);
    const tx = wx + (-0.5 + zx * ch) * Lh;
    const ty = wy + (-sh + k * ch) * Lh;
    // arm and hand (broad chord, trailing edge toward the tail)
    this.cap(sxs - 0.9, sys, wx - 0.6, wy, 1.6, 1.25);
    this.cap(
      wx - 0.4,
      wy,
      wx + (tx - wx) * 0.62,
      wy + (ty - wy) * 0.62,
      1.3,
      0.9,
    );
    // primaries: separated fingers fanning back from the tip
    const hx = tx - wx;
    const hy = ty - wy;
    const hl = Math.max(0.01, Math.hypot(hx, hy));
    const nx = hx / hl;
    const ny = hy / hl;
    // fingers rotate away from the hand line toward the tail, one by one
    const sg = ny < 0 ? -1 : 1;
    const bx = wx + hx * 0.4;
    const by = wy + hy * 0.4;
    const fl = hl * 0.6 + 2.2;
    for (let i = 0; i < 5; i += 1) {
      const a = (i * 0.3 - 0.08) * sg;
      const ca2 = Math.cos(a);
      const sa2 = Math.sin(a);
      const dx = nx * ca2 - ny * sa2;
      const dy = nx * sa2 + ny * ca2;
      const len = fl * (1 - i * 0.07);
      this.cap(bx - i * 0.3, by, bx + dx * len, by + dy * len, 0.6, 0.26);
    }
  }

  buildCrow() {
    this.ncap = 0;
    const fw = this.flapW;
    const ph = this.phase;
    // wing elevation: asymmetric sine (fast downstroke), eased into a glide dihedral
    const flapTh =
      ph < 0.4
        ? 0.15 + 0.95 * Math.cos((Math.PI * ph) / 0.4)
        : 0.15 - 0.95 * Math.cos((Math.PI * (ph - 0.4)) / 0.6);
    const th = lerp(0.12, flapTh, fw);
    const up = ph >= 0.4 ? Math.sin((Math.PI * (ph - 0.4)) / 0.6) : 0;
    const fold = -0.9 * up * fw; // hand folds on the upstroke
    const tuck = up * fw;
    this.wing(false, th, fold, tuck);
    // body, head, beak, tail fan
    this.cap(-3.6, 0.3, 2.6, -0.4, 1.3, 1.5);
    this.cap(3.0, -0.6, 4.2, -1.1, 1.05, 1.05); // neck
    this.cap(5.0, -1.4, 5.2, -1.5, 1.6, 1.6); // head
    this.cap(6.2, -1.5, 10.2, -0.6, 0.75, 0.1); // beak
    // tail: a wedge that opens into three rounded feather lobes
    this.cap(-3.6, 0.4, -6.4, 0.6, 0.8, 1.0);
    for (let j = -1; j <= 1; j += 1) {
      this.cap(-5.6, 0.6, -9.8, 0.7 + j * 1.7, 0.6, 0.85);
    }
    this.wing(true, th, fold, tuck);
  }

  inCrow(px: number, py: number): boolean {
    const c = this.caps;
    for (let k = 0; k < this.ncand; k += 1) {
      const o = this.cand[k]! * 6;
      const ax = c[o]!;
      const ay = c[o + 1]!;
      const dx = c[o + 2]! - ax;
      const dy = c[o + 3]! - ay;
      const qx = px - ax;
      const qy = py - ay;
      const ll = dx * dx + dy * dy;
      const tt = ll > 1e-6 ? clamp((qx * dx + qy * dy) / ll) : 0;
      const rr = c[o + 4]! + (c[o + 5]! - c[o + 4]!) * tt;
      const ex = qx - dx * tt;
      const ey = qy - dy * tt;
      if (ex * ex + ey * ey < rr * rr) return true;
    }
    return false;
  }

  draw(grid: AsciiGrid, p: SceneParams) {
    const { cols, rows } = this;
    const t = this.t;
    const fog = clamp(p.fog ?? 1, 0, 3);
    const sunH = clamp(p.sun ?? 0.3, 0, 1);
    const bright = 0.95 + 0.45 * sunH;
    const sunX = cols * 0.6;
    const sunY = rows * (0.55 - 0.3 * sunH);
    const Rr = rows * 0.27 * (1.08 - 0.15 * sunH); // radius in rows
    const Ru = Rr * 2; // in square units
    const rayRot = t * 0.035;

    // ridgelines: row of each layer's crest per column
    for (let l = 0; l < LAYERS; l += 1) {
      const base = rows * L_BASE[l]! + this.camAlt * L_PAR[l]! * 0.6 * this.S;
      const amp = rows * L_AMP[l]!;
      const fq = L_FREQ[l]! * (132 / Math.max(64, cols)) ** 0.3;
      for (let x = 0; x < cols; x += 1) {
        const u = (x + this.worldX * L_PAR[l]!) * fq;
        // broad fbm massif plus sharp ridged peaks riding on it
        const n = clamp((fbm(u, l * 7.3 + 0.5, 4, 31 + l) - 0.5) * 2.4 + 0.5);
        const pk = 1 - Math.abs(2 * noise2(u * 1.9, l + 0.5, 50 + l) - 1);
        this.ridge[l * cols + x] = base - amp * n * (0.55 + 0.45 * pk * pk);
      }
    }

    let skyD = 0;
    const sky = (x: number, y: number) => {
      const yn = y / rows;
      let L = lerp(0.05, 0.34, smoothstep(0, 0.68, yn) ** 1.3) * bright;
      const dx = x - sunX;
      const dy = (y - sunY) * 2;
      const d = Math.sqrt(dx * dx + dy * dy) / Ru;
      // wide horizontal dawn glow + tight corona
      const wide = Math.sqrt(dx * dx * 0.07 + dy * dy * 1.6) / Ru;
      L += 0.26 * Math.exp(-wide * 0.7) * bright;
      skyD = d;
      if (d < 1) return 0;
      L += 0.24 * Math.exp(-(d - 1) * 2.6) * bright;
      if (d < 3.2) {
        const a = Math.atan2(dy, dx);
        const ray = Math.cos(a * 11 + rayRot) * 0.5 + 0.5;
        const ray2 = ray * ray;
        L += 0.11 * ray2 * ray2 * Math.exp(-(d - 1) * 0.9) * bright;
      }
      return L;
    };

    const n = cols * rows;
    let hazeV = 0;
    let cloudV = 0;
    for (let y = 0; y < rows; y += 1) {
      const yc = y + 0.5;
      for (let x = 0; x < cols; x += 1) {
        const i = y * cols + x;
        const xc = x + 0.5;
        let L = sky(xc, yc);
        const sd = skyD;
        let ch = 0;
        const thr = (bayer8(x, y) - 0.5) * 0.09;
        let isDisk = false;
        if (sd < 1) {
          // sun disk: solid, limb-darkened I = 0.62 + 0.38·μ (μ = cos of view angle)
          isDisk = true;
          const mu = Math.sqrt(1 - sd * sd);
          L = (0.6 + 0.4 * mu) * (0.9 + 0.1 * bright);
          // two thin haze bands drift slowly across the lower disk
          const rel = (yc - sunY) / Rr;
          const hw = (0.45 + 0.25 * fog) / Rr;
          const b1 = 0.3 + 0.06 * Math.sin(t * 0.13);
          const b2 = 0.62 + 0.05 * Math.sin(t * 0.09 + 1.7);
          if (
            Math.abs(rel - b1) < hw ||
            (fog > 0.25 && Math.abs(rel - b2) < hw)
          ) {
            L *= 0.7;
            ch = 45; // -
          }
        }
        // drifting haze streaks across the sky and sun (horizontal noise)
        // haze + cloud noise is long and thin: sample on even columns, reuse on odd
        if ((x & 1) === 0) {
          const hz = noise2(xc * 0.05 - this.cloudX * 0.4, yc * 0.9, 77);
          hazeV = smoothstep(0.62, 0.9, hz) * (0.25 + 0.3 * fog);
          cloudV = 0;
          if (yc < rows * 0.62) {
            const cn = fbm((xc + this.cloudX) * 0.028, yc * 0.42 + 3, 3, 5);
            cloudV =
              smoothstep(0.66, 0.78, cn) * smoothstep(0, rows * 0.15, yc);
          }
        }
        const haze = hazeV;
        if (!isDisk) L += haze * 0.06;
        // thin clouds: stretched fbm, dark against the sun, ember-lit elsewhere
        const cloud = cloudV;
        if (cloud > 0.05 && !isDisk) {
          const lit = L + 0.12 * cloud;
          L = lerp(L, lit, cloud);
          if (!ch) ch = cloud > 0.5 ? 126 : 45; // ~ -
        }
        // ridges (nearest wins), fogged toward the sky colour behind them
        let layer = -1;
        let tex = 0;
        for (let l = LAYERS - 1; l >= 0; l -= 1) {
          if (yc >= this.ridge[l * cols + x]!) {
            layer = l;
            break;
          }
        }
        if (layer >= 0) {
          const crest = this.ridge[layer * cols + x]!;
          const depth = (yc - crest) / (rows * L_AMP[layer]!);
          let f = 1 - Math.exp(-fog * L_DIST[layer]!);
          f +=
            (1 - f) *
            clamp(
              fog *
                0.5 *
                (0.2 + L_DIST[layer]! / 3) *
                smoothstep(0.2, 1.6, depth),
            ); // valley mist
          tex =
            (noise2(
              xc * 0.35 + this.worldX * L_PAR[layer]! * 0.35,
              yc * 0.6,
              3 + layer,
            ) -
              0.5) *
            0.2;
          const behind = isDisk ? 0.85 : L;
          L = lerp(0.035, behind * 0.92, f);
          ch = 0;
          // crest glyph from the local slope, rim-lit near the sun
          if (yc - crest < 1) {
            const sl =
              this.ridge[layer * cols + Math.min(cols - 1, x + 1)]! -
              this.ridge[layer * cols + Math.max(0, x - 1)]!;
            ch = sl < -0.45 ? 47 : sl > 0.45 ? 92 : yc - crest < 0.5 ? 95 : 45;
            L += 0.1 * Math.exp(-Math.abs(xc - sunX) / (Ru * 1.4)) + 0.04;
          }
        }
        L = clamp(L);
        this.lum[i] = L;
        let fgL = L * 1.08 + 0.06;
        let bgL = L * 0.85;
        if (layer >= 0) {
          // rock: the bg colour is the silhouette fill, sparse glyphs give grain
          bgL = L * 1.05;
          fgL = L + (ch ? 0.28 : 0.12);
          if (!ch) ch = rampCode(ROCK_RAMP, clamp(L * 1.25 + tex + thr * 1.6));
        } else if (isDisk && !ch) {
          ch = sd > 0.93 ? CH.dark : CH.full; // ▓ softens the limb
          bgL = L * 0.95;
        } else if (!ch) {
          // sparse texture: the bg gradient carries the sky, glyphs thin out upward
          const dens = 0.18 + 0.82 * smoothstep(0.15, 0.6, L);
          ch =
            hash2(x, y, 11) < dens
              ? rampCode(SKY_RAMP, clamp((L - 0.08) * 1.35 + thr))
              : 32;
        }
        this.code[i] = ch;
        this.col[i] = pick(FG, clamp(fgL));
        this.bgc[i] = pick(BG, bgL);
      }
    }

    // distant flock: two-glyph birds, \/ wings up and /\ wings down
    for (let b = 0; b < NB; b += 1) {
      const x = Math.floor(this.bx[b]!);
      const y = Math.floor(this.by[b]! + this.camAlt * 0.1);
      if (x < 0 || y < 0 || x >= cols - 1 || y >= rows) continue;
      const i = y * cols + x;
      const sl = this.lum[i]!;
      // dark against the glow, lit against the dark sky; fog pulls toward the sky
      const L =
        sl > 0.45 ? lerp(0.04, sl, clamp(fog * 0.15, 0, 0.5)) : clamp(sl + 0.3);
      const up = this.bph[b]! < 0.5;
      this.code[i] = up ? 92 : 47;
      this.code[i + 1] = up ? 47 : 92;
      this.col[i] = pick(FG, L);
      this.col[i + 1] = pick(FG, L);
    }

    // crow: 2×2 quadrants per cell, each supersampled 2×2
    this.buildCrow();
    this.cm.fill(0);
    let x0 = 1e9;
    let x1 = -1e9;
    let y0 = 1e9;
    let y1 = -1e9;
    for (let c = 0; c < this.ncap; c += 1) {
      const o = c * 6;
      const r = Math.max(this.caps[o + 4]!, this.caps[o + 5]!);
      x0 = Math.min(x0, this.caps[o]! - r, this.caps[o + 2]! - r);
      x1 = Math.max(x1, this.caps[o]! + r, this.caps[o + 2]! + r);
      y0 = Math.min(y0, this.caps[o + 1]! - r, this.caps[o + 3]! - r);
      y1 = Math.max(y1, this.caps[o + 1]! + r, this.caps[o + 3]! + r);
    }
    const cx0 = Math.max(0, Math.floor(x0));
    const cx1 = Math.min(cols - 1, Math.ceil(x1));
    const cy0 = Math.max(0, Math.floor(y0 / 2));
    const cy1 = Math.min(rows - 1, Math.ceil(y1 / 2));
    for (let y = cy0; y <= cy1; y += 1) {
      for (let x = cx0; x <= cx1; x += 1) {
        this.ncand = 0;
        for (let c = 0; c < this.ncap; c += 1) {
          const b = c * 4;
          if (
            this.box[b]! < x + 1 &&
            this.box[b + 2]! > x &&
            this.box[b + 1]! < y * 2 + 2 &&
            this.box[b + 3]! > y * 2
          ) {
            this.cand[this.ncand++] = c;
          }
        }
        if (this.ncand === 0) continue;
        let mask = 0;
        for (let q = 0; q < 4; q += 1) {
          const qx = q & 1;
          const qy = q >> 1;
          let hits = 0;
          for (let s = 0; s < 4; s += 1) {
            const px = x + (qx * 2 + (s & 1) + 0.5) / 4;
            const py = (y + (qy * 2 + (s >> 1) + 0.5) / 4) * 2;
            if (this.inCrow(px, py)) hits += 1;
          }
          if (hits >= 2) mask |= 1 << q;
        }
        if (mask) {
          const i = y * cols + x;
          this.code[i] = QUAD[mask]!;
          this.col[i] = INK;
          this.cm[i] =
            1 +
            (mask & 1) +
            ((mask >> 1) & 1) +
            ((mask >> 2) & 1) +
            (mask >> 3);
        }
      }
    }

    // rim light: one cell of warm outline glyphs on the sun-facing side
    let sdx = sunX - this.sx;
    let sdy = (sunY - this.sy) * 2;
    const sl = Math.hypot(sdx, sdy) || 1;
    sdx /= sl;
    sdy /= sl;
    const rx0 = Math.max(1, cx0 - 1);
    const rx1 = Math.min(cols - 2, cx1 + 1);
    const ry0 = Math.max(1, cy0 - 1);
    const ry1 = Math.min(rows - 2, cy1 + 1);
    for (let y = ry0; y <= ry1; y += 1) {
      for (let x = rx0; x <= rx1; x += 1) {
        const i = y * cols + x;
        if (this.cm[i]) continue;
        const l = this.cm[i - 1]!;
        const r = this.cm[i + 1]!;
        const u = this.cm[i - cols]!;
        const d = this.cm[i + cols]!;
        if (!(l | r | u | d)) continue;
        const gx = r - l; // toward the crow
        const gy = d - u;
        const gl = Math.hypot(gx, gy * 2) || 1;
        const face = (-gx * sdx - gy * 2 * sdy) / gl;
        if (face < -0.25) continue;
        const ax = Math.abs(gx);
        const ay = Math.abs(gy);
        this.code[i] =
          gx === 0 && gy === 0
            ? 126 // ~
            : ay >= 2 * ax
              ? gy > 0
                ? 95 // _
                : 39 // '
              : ax >= 2 * ay
                ? gx > 0
                  ? 40 // (
                  : 41 // )
                : gx * gy > 0
                  ? 47 // /
                  : 92; // \
        this.col[i] = pick(FG, clamp(0.55 + 0.4 * face));
      }
    }

    for (let i = 0; i < n; i += 1) {
      grid.setCode(i, this.code[i]!, this.col[i]!, this.bgc[i]!);
    }
  }
}

const rampCode = (ramp: string, v: number) =>
  ramp.charCodeAt(Math.min(ramp.length - 1, Math.floor(v * ramp.length)));

const SEED = 7;
const WARM = 360;

function create(params: SceneParams): AsciiScene {
  let sim: Sim | null = null;
  const ensure = (grid: AsciiGrid) => {
    if (!sim || sim.cols !== grid.cols || sim.rows !== grid.rows) {
      sim = new Sim(grid.cols, grid.rows, SEED);
      for (let k = 0; k < WARM; k += 1) sim.step(params, null);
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
      s.draw(grid, params);
    },
    staticFrame(grid) {
      const s = new Sim(grid.cols, grid.rows, SEED);
      for (let k = 0; k < WARM; k += 1) s.step(params, null);
      s.draw(grid, params);
    },
  };
}

const crow: SceneDef = {
  id: "crow",
  title: "Sun crow",
  caption:
    "A black crow flaps and glides toward a huge low dawn sun over layers of fogged mountain ridges, with a far flock of birds.",
  physics: [
    "Point-mass glider: lift = kL·cl·v² normal to flight, drag = kD·v², glide ratio ≈ 7.5.",
    "Downstroke (40 % of each beat) adds thrust and a lift impulse; upstroke costs a little.",
    "Altitude autopilot: bouts of flaps when low or slow, otherwise long glides; cl trims the dive.",
    "Gusty headwind shifts airspeed (ground speed conserved); parallax ridges fog as 1 − e^(−density·distance).",
    "Far flock steers with boids: separation, alignment, cohesion.",
  ],
  hint: "hover to set altitude, press to flap",
  colors: pal.colors,
  fps: 30,
  params: [
    { key: "wind", label: "headwind", min: -3, max: 8, step: 0.1, value: 2.5 },
    {
      key: "fog",
      label: "fog density",
      min: 0,
      max: 2.5,
      step: 0.05,
      value: 1,
    },
    {
      key: "flap",
      label: "flap strength",
      min: 0.4,
      max: 2,
      step: 0.05,
      value: 1,
    },
    { key: "sun", label: "sun height", min: 0, max: 1, step: 0.01, value: 0.3 },
  ],
  create,
};

export default crow;

/** Exposed for tests. */
export { Sim as CrowSim };

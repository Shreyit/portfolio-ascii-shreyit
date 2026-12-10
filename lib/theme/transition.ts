// The theme dissolve: a full-viewport canvas floods the screen with the new
// theme's background behind a radial front of ASCII glyphs, the theme flips
// underneath at the midpoint, then a second front clears it from the same
// origin. Loaded on the first toggle only (see ThemeToggle).
import {
  AHEAD,
  BEHIND,
  RAMP,
  RAMP_LAST,
  cellNoise,
  cellPhase,
  frontRadius,
  maxRadius,
  timeline,
} from "./dissolve";
import { THEME_COLORS, type Theme } from "./theme";

const CELL_W = 10;
const CELL_H = 18;
const MAX_DPR = 1.5;
/** Glyph band width, in cells' worth of distance. */
const BAND_CELLS = 7;
const DURATION = 720;
const INK: Record<Theme, string> = { dark: "#ecebe4", light: "#17161a" };

interface Options {
  to: Theme;
  /** Origin in CSS px (the toggle button or pointer). */
  x: number;
  y: number;
  /** Switches the theme; called once, at the midpoint. */
  apply: () => void;
}

function buildAtlas(cw: number, ch: number, ink: string, font: string) {
  const atlas = document.createElement("canvas");
  atlas.width = Math.ceil(cw * RAMP.length);
  atlas.height = Math.ceil(ch);
  const ctx = atlas.getContext("2d");
  if (!ctx) return atlas;
  ctx.fillStyle = ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `${Math.round(ch * 0.72)}px ${font}`;
  for (let i = 0; i < RAMP_LAST; i += 1) {
    ctx.fillText(RAMP[i]!, cw * i + cw / 2, ch / 2);
  }
  // The solid block as a rect: fonts draw it short of the cell.
  ctx.fillRect(cw * RAMP_LAST, 0, cw, ch);
  return atlas;
}

export function playThemeTransition({
  to,
  x,
  y,
  apply,
}: Options): Promise<void> {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    apply();
    return Promise.resolve();
  }
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.setAttribute("aria-hidden", "true");
  canvas.className = "theme-dissolve";

  const cw = CELL_W * dpr;
  const ch = CELL_H * dpr;
  const cols = Math.ceil(width / CELL_W);
  const rows = Math.ceil(height / CELL_H);
  const band = BAND_CELLS * CELL_W;
  const reach = maxRadius(x, y, width, height) + band;
  const atlas = buildAtlas(
    cw,
    ch,
    INK[to],
    getComputedStyle(document.body).fontFamily || "monospace",
  );

  // Per-cell distance from the origin, roughened by noise, and a flicker
  // offset: computed once so frames allocate nothing.
  const count = cols * rows;
  const dist = new Float32Array(count);
  const flick = new Uint8Array(count);
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const i = r * cols + c;
      const n = cellNoise(c, r);
      dist[i] =
        Math.hypot((c + 0.5) * CELL_W - x, (r + 0.5) * CELL_H - y) +
        n * band * 0.9;
      flick[i] = Math.floor(n * 251);
    }
  }

  const bg = THEME_COLORS[to];
  document.body.appendChild(canvas);

  return new Promise((resolve) => {
    let start = -1;
    let frame = 0;
    let applied = false;
    let finished = false;

    const finish = () => {
      if (finished) return;
      finished = true;
      if (!applied) apply();
      canvas.remove();
      resolve();
    };
    // If frames stall (background tab), still land on the new theme.
    const failsafe = window.setTimeout(finish, DURATION * 3);

    const draw = (now: number) => {
      if (finished) return;
      if (start < 0) start = now;
      const { phase, progress, done } = timeline(now - start, DURATION);
      if (phase === 2 && !applied) {
        applied = true;
        apply();
      }
      if (done) {
        window.clearTimeout(failsafe);
        finish();
        return;
      }
      const radius = frontRadius(progress, reach, band);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = bg;
      frame += 1;
      for (let r = 0; r < rows; r += 1) {
        const py = r * ch;
        for (let c = 0; c < cols; c += 1) {
          const i = r * cols + c;
          const state = cellPhase(dist[i]!, radius, band);
          const px = c * cw;
          if (phase === 1) {
            // Flood: glyphs at the front, solid background behind it.
            if (state === AHEAD) continue;
            if (state === BEHIND) {
              ctx.fillRect(px, py, cw, ch);
              continue;
            }
          } else {
            // Clear: solid ahead of the front, glyphs thinning behind it.
            if (state === BEHIND) continue;
            if (state === AHEAD) {
              ctx.fillRect(px, py, cw, ch);
              continue;
            }
          }
          let g = phase === 1 ? state : RAMP_LAST - state;
          g += ((frame + flick[i]!) % 3) - 1;
          if (g <= 0) continue;
          if (g > RAMP_LAST) g = RAMP_LAST;
          ctx.drawImage(atlas, g * cw, 0, cw, ch, px, py, cw, ch);
        }
      }
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
  });
}

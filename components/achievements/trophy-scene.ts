import type { AsciiGrid } from "@/components/ascii/engine/grid";
import type { AsciiScene } from "@/components/ascii/engine/scene";
import { SceneColors, hash2, pick } from "@/components/scenes/kit";

// A gold cup turning on its stand: a lathe (surface of revolution) traced
// per cell, lit by a key light that sweeps with the rotation, plus a glint
// that runs up the rim and a few sparkles orbiting the cup.
export const TROPHY_COLS = 26;
export const TROPHY_ROWS = 15;

const pal = new SceneColors();
const GOLD = pal.ramp(
  ["#3a2408", "#8a5a12", "#d99a2b", "#ffd36b", "#fff4cf"],
  14,
);
const SPARK = pal.add("#fff8e0");
export const TROPHY_COLOURS: readonly string[] = pal.colors;

const RAMP = " .:-=+*#%@";

/**
 * Cup profile: radius (in cell widths) at height v (0 = base, 1 = rim).
 * Base plate, stem, knot, then the bowl flaring to the rim.
 */
export function profile(v: number): number {
  if (v < 0.08) return 4.2; // plinth
  if (v < 0.14) return 3.0;
  if (v < 0.36) return 0.9 + (v > 0.24 && v < 0.3 ? 0.7 : 0); // stem + knot
  if (v < 0.42) return 1.6;
  const b = (v - 0.42) / 0.58; // bowl
  return 2.2 + 4.6 * Math.sin(b * Math.PI * 0.52);
}

/** Handle loops sit at the bowl's sides: x offset beyond the bowl. */
function handle(v: number, r: number): number | null {
  if (v < 0.58 || v > 0.9) return null;
  const t = (v - 0.58) / 0.32;
  return r + 1.2 + 1.3 * Math.sin(t * Math.PI);
}

export function createTrophyScene(): AsciiScene {
  const draw = (grid: AsciiGrid, timeMs: number) => {
    const t = timeMs / 1000;
    const spin = t * 0.9;
    const cx = grid.cols / 2;
    const top = 1;
    const bottom = grid.rows - 1;
    const glintV = (t * 0.35) % 1.4; // glint climbs the cup, then rests
    grid.clear();
    for (let y = top; y < bottom; y += 1) {
      const v = 1 - (y - top) / (bottom - top - 1);
      const r = profile(v);
      const h = handle(v, r);
      for (let x = 0; x < grid.cols; x += 1) {
        // Cells are about twice as tall as wide: x in cell units already.
        const dx = (x + 0.5 - cx) / 1;
        const i = y * grid.cols + x;
        if (Math.abs(dx) <= r) {
          // Point on the lathe surface facing us: angle around the axis.
          const s = dx / r;
          const theta = Math.asin(Math.max(-1, Math.min(1, s)));
          // Normal turns with the cup; light from upper left, rotating.
          const nz = Math.cos(theta);
          const light =
            0.25 +
            0.55 * Math.max(0, Math.cos(theta + Math.sin(spin) * 0.9 - 0.5)) +
            0.35 * Math.pow(Math.max(0, Math.cos(theta - spin * 1.3)), 18);
          let lum = Math.min(1, light * (0.55 + 0.45 * nz));
          // Rim band and engraved ring on the bowl.
          if (v > 0.97) lum = Math.min(1, lum + 0.25);
          if (Math.abs(v - 0.66) < 0.02) lum *= 0.6;
          // Glint travelling up.
          if (Math.abs(v - glintV) < 0.05 && s > -0.2 && s < 0.5) lum = 1;
          const ch = RAMP.charCodeAt(
            Math.max(
              1,
              Math.min(RAMP.length - 1, Math.round(lum * (RAMP.length - 1))),
            ),
          );
          grid.setCode(i, ch, pick(GOLD, lum));
        } else if (h !== null && Math.abs(Math.abs(dx) - h) < 0.6) {
          // Handles: thin loops, a bit dimmer on the far side of the spin.
          const side = dx < 0 ? -1 : 1;
          const lum = 0.45 + 0.35 * Math.max(0, Math.sin(spin) * side);
          grid.setCode(i, side < 0 ? 40 : 41, pick(GOLD, lum)); // ( )
        }
      }
    }
    // Sparkles orbiting the bowl.
    for (let k = 0; k < 4; k += 1) {
      const a = spin * 0.8 + (k * Math.PI) / 2;
      const x = Math.round(cx + Math.cos(a) * 10.5);
      const y = Math.round(top + 2 + k * 1.5 + Math.sin(a) * 1.2);
      const tw = hash2(k, Math.floor(t * 4), 7);
      if (Math.sin(a) > -0.2 && tw > 0.3 && x >= 0 && x < grid.cols) {
        grid.set(x, y, tw > 0.75 ? "*" : "+", SPARK);
      }
    }
  };
  return {
    init(grid) {
      draw(grid, 0);
    },
    update(grid, timeMs) {
      draw(grid, timeMs);
    },
    staticFrame(grid) {
      draw(grid, 1200);
    },
  };
}

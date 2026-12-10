// Dev-only preview: renders a scene headlessly to an HTML file that can be
// screenshotted. Skipped unless SCENE_PREVIEW is set, e.g.
//   SCENE_PREVIEW=pond SCENE_OUT=/tmp/pond.html SCENE_FRAMES=120 pnpm vitest run components/scenes/preview.test.ts
// SCENE_STATIC=1 renders staticFrame instead of animating.
import { writeFileSync } from "node:fs";
import { describe, it } from "vitest";
import { AsciiGrid } from "@/components/ascii/engine/grid";
import { EXTRA_BASE } from "@/components/ascii/engine/palette";
import type { PointerInput } from "@/components/ascii/engine/scene";
import { defaultParams, type SceneDef } from "./types";

const id = process.env.SCENE_PREVIEW;
const COLS = Number(process.env.SCENE_COLS ?? 132);
const ROWS = Number(process.env.SCENE_ROWS ?? 40);

const escape = (c: string) =>
  c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === "&" ? "&amp;" : c;

function toHtml(grid: AsciiGrid, colors: readonly string[]): string {
  // Theme palette stand-ins for indices below EXTRA_BASE.
  const color = (i: number) =>
    i >= EXTRA_BASE ? (colors[i - EXTRA_BASE] ?? "#f0f") : "#ecebe4";
  let body = "";
  for (let y = 0; y < grid.rows; y += 1) {
    for (let x = 0; x < grid.cols; x += 1) {
      const i = y * grid.cols + x;
      const ch = String.fromCharCode(grid.chars[i]!);
      const bg = grid.bgs[i] ? `background:${color(grid.bgs[i]!)};` : "";
      body += `<i style="color:${color(grid.colors[i]!)};${bg}">${escape(ch)}</i>`;
    }
    body += "<br>";
  }
  return `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:#06070b;padding:12px}
.g{font:13px/1 "JetBrains Mono",Menlo,monospace;white-space:pre}
.g i{font-style:normal;display:inline-block;width:7.8px;height:15.6px;line-height:15.6px;text-align:center;overflow:hidden;vertical-align:top}
</style><div class="g">${body}</div>`;
}

describe.skipIf(!id)("scene preview", () => {
  it(`renders ${id}`, async () => {
    const mod = (await import(`./${id}.ts`)) as { default: SceneDef };
    const def = mod.default;
    const grid = new AsciiGrid(COLS, ROWS);
    const scene = def.create(defaultParams(def));
    if (process.env.SCENE_STATIC) {
      scene.staticFrame(grid);
    } else {
      scene.init(grid);
      const frames = Number(process.env.SCENE_FRAMES ?? 90);
      const pointer: PointerInput = { x: 0, y: 0, active: false };
      const started = performance.now();
      for (let f = 0; f < frames; f += 1) {
        scene.update(grid, f * 33.3, 33.3, pointer);
      }
      const ms = (performance.now() - started) / frames;
      console.log(`${id}: ${ms.toFixed(2)} ms/frame over ${frames} frames`);
    }
    writeFileSync(
      process.env.SCENE_OUT ?? `/tmp/${id}.html`,
      toHtml(grid, def.colors),
    );
  });
});

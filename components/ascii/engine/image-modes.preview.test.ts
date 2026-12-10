// Dev-only: renders an avatar frame in every mode to HTML. Skipped unless
// AVATAR_PREVIEW=<raw rgba file> AVATAR_W/H and AVATAR_OUT are set, e.g.
//   magick public/avatar/kurta-2.webp rgba:/tmp/k.rgba
//   AVATAR_PREVIEW=/tmp/k.rgba AVATAR_W=270 AVATAR_H=360 AVATAR_OUT=/tmp/a.html pnpm vitest run image-modes.preview
import { readFileSync, writeFileSync } from "node:fs";
import { describe, it } from "vitest";
import frames from "@/public/avatar/frames.json";
import { AsciiGrid } from "./grid";
import { PaletteLut, RENDER_MODES, renderBitmap } from "./image-modes";
import { EXTRA_BASE } from "./palette";

const file = process.env.AVATAR_PREVIEW;

describe.skipIf(!file)("avatar preview", () => {
  it("renders every mode", () => {
    const width = Number(process.env.AVATAR_W);
    const height = Number(process.env.AVATAR_H);
    const data = new Uint8ClampedArray(readFileSync(file!));
    const lut = new PaletteLut(frames.palette, EXTRA_BASE);
    const cols = Number(process.env.AVATAR_COLS ?? 64);
    const rows = Math.round((cols * 0.6 * height) / width / 1.2);
    let html = `<!doctype html><meta charset="utf-8"><style>body{background:#06070b;margin:8px;display:flex;flex-wrap:wrap;gap:12px;font:10px/1 Menlo,monospace}.g i{font-style:normal;display:inline-block;width:6px;height:12px;line-height:12px;text-align:center;overflow:hidden;vertical-align:top}h3{color:#888;font:12px Menlo;margin:4px 0}</style>`;
    for (const mode of RENDER_MODES) {
      const grid = new AsciiGrid(cols, rows);
      renderBitmap(
        grid,
        { width, height, data },
        { mode, lut, x: 0, y: 0, cols, rows },
      );
      let body = "";
      for (let y = 0; y < rows; y += 1) {
        for (let x = 0; x < cols; x += 1) {
          const i = y * cols + x;
          const c = frames.palette[grid.colors[i]! - EXTRA_BASE] ?? "#06070b";
          const bg = grid.bgs[i]
            ? `background:${frames.palette[grid.bgs[i]! - EXTRA_BASE]};`
            : "";
          const ch = String.fromCharCode(grid.chars[i]!);
          const glyph = ch === "▀" ? "" : ch;
          const top =
            ch === "▀"
              ? `background:linear-gradient(${c} 50%, ${bg ? frames.palette[grid.bgs[i]! - EXTRA_BASE] : "transparent"} 50%);`
              : bg;
          body += `<i style="color:${c};${top}">${glyph === "<" ? "&lt;" : glyph}</i>`;
        }
        body += "<br>";
      }
      html += `<div><h3>${mode}</h3><div class="g">${body}</div></div>`;
    }
    writeFileSync(process.env.AVATAR_OUT!, html);
  });
});

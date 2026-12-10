#!/usr/bin/env node
// Builds the avatar frames the hero and press stage render as ASCII, dots
// or blocks: each photo is cut out, then warped to a few yaw angles (a
// perspective "head turn" of the photo plane — there are no extra photos,
// so the angles are an illusion that reads well at character resolution).
// Writes public/avatar/<name>-<i>.webp (with alpha) and one shared palette.
//   node scripts/build-avatar-frames.mjs kurta=<photo.png> scarf=<photo.png>
// Photos with a flat black backdrop are keyed by flood fill from the
// corners (hair stays: it is dark but not connected to the backdrop).
// Needs ImageMagick 7 (`magick`). The source photos are never committed.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const OUT = join(import.meta.dirname, "..", "public", "avatar");
const W = 270;
const H = 360;
/** Yaw angles in degrees, left to right. */
const ANGLES = [-18, -9, 0, 9, 18];
const PALETTE_SIZE = 72;

const sources = process.argv.slice(2).map((arg) => {
  const [name, path] = arg.split("=");
  if (!name || !path) throw new Error(`expected name=path, got ${arg}`);
  return { name, path };
});
if (sources.length === 0) {
  throw new Error("usage: build-avatar-frames.mjs kurta=a.png scarf=b.png");
}

const magick = (...args) =>
  execFileSync("magick", args, { encoding: "utf8", maxBuffer: 64 << 20 });

const tmp = mkdtempSync(join(tmpdir(), "avatar-"));
mkdirSync(OUT, { recursive: true });

/** Corner pairs for a yaw of `deg`: the near edge grows, the far one shrinks. */
function perspective(deg) {
  const t = (deg * Math.PI) / 180;
  const squeeze = Math.cos(t);
  const depth = Math.sin(t) * 0.16;
  const left = 1 - depth; // > 1 when turned left (left edge nearer)
  const right = 1 + depth;
  const w = W * squeeze;
  const x0 = (W - w) / 2;
  const x1 = x0 + w;
  const yl = (H * (1 - left)) / 2;
  const yr = (H * (1 - right)) / 2;
  const pts = [
    [0, 0, x0, yl],
    [W, 0, x1, yr],
    [W, H, x1, H - yr],
    [0, H, x0, H - yl],
  ];
  return pts.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ");
}

const frames = [];
for (const { name, path } of sources) {
  const cut = join(tmp, `${name}-cut.png`);
  const info = magick(path, "-format", "%[opaque]", "info:").trim();
  if (info === "True" || info === "true") {
    const [w, h] = magick(path, "-format", "%w %h", "info:")
      .trim()
      .split(" ")
      .map(Number);
    magick(
      path,
      "-fuzz",
      "6%",
      "-fill",
      "none",
      ...[
        [0, 0],
        [w - 1, 0],
        [0, h - 1],
        [w - 1, h - 1],
      ].flatMap(([x, y]) => ["-draw", `color ${x},${y} floodfill`]),
      cut,
    );
  } else {
    magick(path, cut);
  }
  // Fit to the frame, keeping the head near the top.
  const base = join(tmp, `${name}-base.png`);
  magick(
    cut,
    "-resize",
    `${W}x${H}^`,
    "-gravity",
    "north",
    "-background",
    "none",
    "-extent",
    `${W}x${H}`,
    base,
  );
  ANGLES.forEach((deg, i) => {
    const file = join(OUT, `${name}-${i}.webp`);
    magick(
      base,
      "-virtual-pixel",
      "transparent",
      "-distort",
      "Perspective",
      perspective(deg),
      "-quality",
      "86",
      "-define",
      "webp:alpha-quality=90",
      file,
    );
    frames.push(file);
  });
}

// One palette for every frame, so the renderer's glyph atlas is shared.
const sheet = join(tmp, "sheet.png");
magick(...frames, "+append", "-background", "black", "-alpha", "remove", sheet);
const palette = [
  ...magick(
    sheet,
    "-colors",
    String(PALETTE_SIZE),
    "-unique-colors",
    "-depth",
    "8",
    "txt:-",
  ).matchAll(/#([0-9A-F]{6})/gi),
]
  .map((m) => `#${m[1].toLowerCase()}`)
  // Pure black is the keyed backdrop, not a colour of the photo.
  .filter((c) => c !== "#000000");

writeFileSync(
  join(OUT, "frames.json"),
  JSON.stringify(
    {
      width: W,
      height: H,
      angles: ANGLES,
      outfits: sources.map((s) => s.name),
      palette,
    },
    null,
    2,
  ) + "\n",
);
console.log(`wrote ${frames.length} frames, ${palette.length} colours`);

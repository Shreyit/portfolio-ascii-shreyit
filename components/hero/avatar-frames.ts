// The avatar's photo frames (public/avatar), decoded once per page and
// shared by every canvas that draws them (the hero, the press stage).
import { PaletteLut, type Bitmap } from "@/components/ascii/engine/image-modes";
import { EXTRA_BASE } from "@/components/ascii/engine/palette";
import frames from "@/public/avatar/frames.json";
import type { AvatarFrames } from "./avatar-scene";

/** The frames' own colours, in palette order. */
export const AVATAR_PALETTE: readonly string[] = frames.palette;
/** Number of head angles per outfit (left to right). */
export const AVATAR_ANGLES = frames.angles.length;
export const AVATAR_WIDTH = frames.width;
export const AVATAR_HEIGHT = frames.height;

let bitmaps: Bitmap[][] | null = null;
let loading: Promise<Bitmap[][]> | null = null;
let heroFrames: AvatarFrames | null = null;

async function decode(url: string): Promise<Bitmap> {
  const blob = await (await fetch(url)).blob();
  const image = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(frames.width, frames.height);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(image, 0, 0, frames.width, frames.height);
  image.close();
  return ctx.getImageData(0, 0, frames.width, frames.height);
}

/**
 * Fetches and decodes every frame once (about 160 KB of WebP); later calls
 * share the same promise. Resolves to bitmaps[outfit][angle], angles left
 * to right.
 */
export function loadAvatarBitmaps(): Promise<Bitmap[][]> {
  loading ??= Promise.all(
    frames.outfits.map((outfit) =>
      Promise.all(
        frames.angles.map((_, i) => decode(`/avatar/${outfit}-${i}.webp`)),
      ),
    ),
  ).then((list) => {
    bitmaps = list;
    return list;
  });
  return loading;
}

/** The decoded bitmaps if they have loaded, else null (no fetch). */
export function loadedAvatarBitmaps(): Bitmap[][] | null {
  return bitmaps;
}

/** Loads the frames with the full avatar palette (the hero's lookup). */
export function loadFrames(): Promise<AvatarFrames> {
  return loadAvatarBitmaps().then((list) => {
    heroFrames ??= {
      frames: list,
      lut: new PaletteLut(AVATAR_PALETTE, EXTRA_BASE),
      aspect: frames.width / frames.height,
    };
    return heroFrames;
  });
}

/** The hero's frames if they have loaded, else null. */
export function loadedFrames(): AvatarFrames | null {
  return heroFrames;
}

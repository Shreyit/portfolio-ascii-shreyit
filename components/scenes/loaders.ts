import type { Bed, Sfx } from "@/lib/sound/engine";
import type { SceneDef } from "./types";

export type SceneId =
  "campfire" | "lighthouse" | "crow" | "pond" | "rain" | "aurora" | "reef";

/**
 * Client-side entry per scene: its code is a separate chunk, fetched only
 * when its interlude nears the viewport. `bed` is the ambient sound while
 * it is on screen, `press` the sound a click/tap on it makes.
 */
export const SCENE_CLIENT: Record<
  SceneId,
  { load: () => Promise<{ default: SceneDef }>; bed: Bed; press: Sfx }
> = {
  campfire: { load: () => import("./campfire"), bed: "fire", press: "stoke" },
  lighthouse: {
    load: () => import("./lighthouse"),
    bed: "sea",
    press: "splash",
  },
  crow: { load: () => import("./crow"), bed: "wind", press: "flap" },
  pond: { load: () => import("./pond"), bed: "water", press: "stone" },
  rain: { load: () => import("./rain"), bed: "rain", press: "thunder" },
  aurora: { load: () => import("./aurora"), bed: "snow", press: "scoop" },
  reef: { load: () => import("./reef"), bed: "underwater", press: "bubble" },
};

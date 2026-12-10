import type { AsciiScene } from "@/components/ascii/engine/scene";

/** A live-tunable physics constant, shown as a slider under the stage. */
export interface SceneParam {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
}

/** A beat source the client can plug in; see SceneDef.clock. */
export interface BeatClock {
  beat: (() => number | null) | null;
}

/** Live parameter values, keyed by SceneParam.key; mutated by the sliders. */
export type SceneParams = Record<string, number>;

/**
 * One diorama in the scenes gallery. Everything here is pure data and
 * pure functions: scene modules never touch the DOM, and `staticFrame`
 * must be deterministic (it is rendered on the server).
 */
export interface SceneDef {
  id: string;
  /** Tab label, two or three words. */
  title: string;
  /** One sentence describing what is on screen (also the aria label). */
  caption: string;
  /** Short notes on the model behind it, one line each. */
  physics: readonly string[];
  /** What the pointer does, e.g. "click to drop a stone". */
  hint: string;
  /** Palette (hex) appended at EXTRA_BASE. At most 80 entries. */
  colors: readonly string[];
  params: readonly SceneParam[];
  /** Optional display treatment for the stage: "crt" adds scanlines, a
   *  vignette and a slight curve (static CSS overlays, no filters). */
  frame?: "crt";
  /** Target frame rate; most scenes run at 30. */
  fps?: number;
  /**
   * Optional external beat clock. The client points `beat` at the sound
   * engine's music clock (beats, or null when the music is not playing) so
   * the scene can lock to what is heard; staticFrame never reads it.
   */
  clock?: BeatClock;
  /** `params` is live: read it every frame, never copy values at create. */
  create(params: SceneParams): AsciiScene;
}

export function defaultParams(def: SceneDef): SceneParams {
  return Object.fromEntries(def.params.map((p) => [p.key, p.value]));
}

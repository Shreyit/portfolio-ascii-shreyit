import type { Tone } from "@/components/LabPanel";
import aurora from "./aurora";
import campfire from "./campfire";
import currents from "./currents";
import lighthouse from "./lighthouse";
import pond from "./pond";
import rain from "./rain";
import reef from "./reef";
import type { SceneDef } from "./types";

export interface SceneEntry {
  def: SceneDef;
  /** Accent hue for the tab and controls while this scene is showing. */
  tone: Tone;
}

/** Gallery order: the first entry is the server-rendered default. */
export const SCENES: readonly SceneEntry[] = [
  { def: campfire, tone: "coral" },
  { def: lighthouse, tone: "violet" },
  { def: currents, tone: "violet" },
  { def: pond, tone: "teal" },
  { def: rain, tone: "rose" },
  { def: aurora, tone: "lime" },
  { def: reef, tone: "sky" },
];

export { INTERLUDE } from "./stage";

export function sceneById(id: string): SceneEntry {
  const entry = SCENES.find((s) => s.def.id === id);
  if (!entry) throw new Error(`unknown scene: ${id}`);
  return entry;
}

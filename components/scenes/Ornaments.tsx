import type { CSSProperties } from "react";
import { hash2 } from "./kit";
import type { SceneId } from "./loaders";

// Little ASCII creatures that drift out of each scene into the page around
// it: birds over the crow's sky, fireflies off the pond, embers off the fire.
// Pure CSS (transform/opacity keyframes), so they cost nothing per frame in JS.
const SPRITES: Record<SceneId, readonly string[]> = {
  lighthouse: ["~", "-~-", "°", ".:", "~~"],
  aurora: ["*", "·", "+", "'", "*"],
  crow: ["\\v/", "^v^", "v", "~v~", "\\/"],
  rain: ["/", "'", ",", "|", "/"],
  reef: ["><>", "o", "°", "<><", "O"],
  campfire: ["*", "+", "'", ".", "*"],
  pond: ["*", "·", "°", "*", "+"],
};

export function Ornaments({ id, seed }: { id: SceneId; seed: number }) {
  const glyphs = SPRITES[id];
  return (
    <div className="ornaments" aria-hidden="true">
      {Array.from({ length: 9 }, (_, i) => {
        const r = (k: number) => hash2(i, k, seed);
        const style = {
          "--x": `${(4 + r(1) * 92).toFixed(1)}%`,
          // Above the band (negative) or below it.
          "--y": `${(r(2) < 0.5 ? -10 - r(3) * 14 : 92 + r(3) * 14).toFixed(1)}%`,
          "--dx": `${((r(4) - 0.5) * 18).toFixed(1)}vw`,
          "--dy": `${((r(5) - 0.6) * 10).toFixed(1)}vh`,
          "--t": `${(14 + r(6) * 18).toFixed(1)}s`,
          "--d": `${(-r(7) * 20).toFixed(1)}s`,
        } as CSSProperties;
        return (
          <span key={i} className="ornament" style={style}>
            {glyphs[i % glyphs.length]}
          </span>
        );
      })}
    </div>
  );
}

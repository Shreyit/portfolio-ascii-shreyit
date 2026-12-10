import type { CSSProperties } from "react";
import { AsciiGrid } from "@/components/ascii/engine/grid";
import type { SceneId } from "./loaders";
import { INTERLUDE, sceneById } from "./registry";
import { InterludeStage } from "./InterludeStage";
import { Ornaments } from "./Ornaments";
import { defaultParams } from "./types";

/**
 * A full-bleed scene between two page sections. The server renders the
 * scene's static frame (also the no-JS and reduced-motion view); the live
 * simulation, its code and its sound load when it nears the viewport.
 */
export function SceneInterlude({ id }: { id: SceneId }) {
  const { def, tone } = sceneById(id);
  const grid = new AsciiGrid(INTERLUDE.cols, INTERLUDE.rows);
  def.create(defaultParams(def)).staticFrame(grid);
  const text = grid.toPlainText();

  return (
    <aside
      className="interlude"
      aria-label={`Scene: ${def.title}`}
      style={{ "--accent": `var(--tone-${tone})` } as CSSProperties}
    >
      <InterludeStage
        id={id}
        caption={def.caption}
        staticText={text}
        frame={def.frame}
      >
        <figure
          className="ascii-figure interlude-stage"
          role="img"
          aria-label={def.caption}
          style={
            {
              "--ascii-cols": INTERLUDE.cols,
              aspectRatio: `${INTERLUDE.cols * 0.6} / ${INTERLUDE.rows * 1.2}`,
            } as CSSProperties
          }
        >
          <pre aria-hidden="true" className="ascii-pre">
            {text}
          </pre>
        </figure>
      </InterludeStage>
      <Ornaments id={id} seed={id.length * 7919 + id.charCodeAt(0)} />
      <div className="interlude-meta">
        <span className="interlude-title">~/scenes/{def.id}</span>
        <span className="interlude-hint">{def.hint}</span>
        <details className="interlude-how">
          <summary>[?] how it works</summary>
          <ul className="interlude-model">
            {def.physics.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </details>
      </div>
    </aside>
  );
}

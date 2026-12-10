import { LabPanel } from "@/components/LabPanel";
import { AsciiGrid } from "@/components/ascii/engine/grid";
import { SCENES, STAGE } from "./registry";
import { ScenesIsland } from "./ScenesIsland";
import { defaultParams } from "./types";

const ID = "scenes";

/** Static first frame of the default scene, rendered on the server. */
function StaticStage() {
  const first = SCENES[0]!;
  const grid = new AsciiGrid(STAGE.cols, STAGE.rows);
  first.def.create(defaultParams(first.def)).staticFrame(grid);
  return (
    <div className="scenes">
      <ul className="scenes-tabs" aria-label="Scenes">
        {SCENES.map(({ def, tone }, i) => (
          <li
            key={def.id}
            className="scenes-tab"
            data-active={i === 0}
            style={{ ["--tab" as string]: `var(--tone-${tone})` }}
          >
            {def.title}
          </li>
        ))}
      </ul>
      <figure
        className="ascii-figure scenes-stage"
        role="img"
        aria-label={first.def.caption}
        style={{
          ["--ascii-cols" as string]: STAGE.cols,
          aspectRatio: `${STAGE.cols * 0.6} / ${STAGE.rows * 1.2}`,
        }}
      >
        <pre aria-hidden="true" className="ascii-pre">
          {grid.toPlainText()}
        </pre>
      </figure>
      <p className="scenes-caption">{first.def.caption}</p>
    </div>
  );
}

export function ScenesSection() {
  return (
    <LabPanel
      tone="teal"
      id={`${ID}-heading`}
      title="Scenes"
      command="~/scenes --physics"
      intro={
        <p className="lab-intro">
          Small worlds drawn only with characters, each running a real model
          underneath: wave equations, Verlet ropes, flocking, heat diffusion,
          ordered dithering. Poke them with the pointer and tune the constants
          below.
        </p>
      }
    >
      <ScenesIsland>
        <StaticStage />
      </ScenesIsland>
    </LabPanel>
  );
}

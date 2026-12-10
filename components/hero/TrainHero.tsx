import type { CSSProperties, ReactNode } from "react";
import { AsciiGrid } from "@/components/ascii/engine/grid";
import { TrainIsland } from "./TrainIsland";
import {
  STILL_FILLS,
  TRAIN_GRID,
  TRAIN_LABEL,
  stillPaths,
  type StillFill,
} from "./train-scene";

/** Coverage patterns, in pixels: ordered-dither style, no anti-aliasing. */
const PATTERNS: Record<string, string> = {
  "75": "M0 0h2v1h-2zM0 1h1v1h-1z",
  "50": "M0 0h1v1h-1zM1 1h1v1h-1z",
  "25": "M0 0h1v1h-1z",
  "12": "M0 0h1v1h-1z",
};

function fillOf(id: string, fill: StillFill): string {
  const [, pct] = fill.split("-");
  return pct ? `url(#${id}-${fill})` : `var(--ink-${fill})`;
}

/**
 * The server-rendered window: the scene's static frame as pixel runs in
 * two inks over the glass's CSS dusk gradient (also the no-JS and
 * reduced-motion view). One for wide screens, one for phones.
 */
function Still({ size }: { size: keyof typeof TRAIN_GRID }) {
  const { cols, rows } = TRAIN_GRID[size];
  const paths = stillPaths(new AsciiGrid(cols, rows));
  const id = `train-${size}`;
  const style = {
    "--ascii-cols": cols,
    "--ascii-min-font": "0px",
    aspectRatio: `${cols * 0.6} / ${rows * 1.2}`,
  } as CSSProperties;
  return (
    <figure
      className={`ascii-figure train-art train-still train-still--${size}`}
      style={style}
      role="img"
      aria-label={TRAIN_LABEL}
    >
      <svg
        viewBox={`0 0 ${cols} ${rows * 2}`}
        preserveAspectRatio="none"
        shapeRendering="crispEdges"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          {STILL_FILLS.filter((f) => f.includes("-")).map((f) => {
            const [ink, pct] = f.split("-") as [string, string];
            const big = pct === "12";
            return (
              <pattern
                key={f}
                id={`${id}-${f}`}
                width={big ? 4 : 2}
                height={big ? 4 : 2}
                patternUnits="userSpaceOnUse"
              >
                <path d={PATTERNS[pct]} fill={`var(--ink-${ink})`} />
              </pattern>
            );
          })}
        </defs>
        {STILL_FILLS.map((f) =>
          paths[f] ? <path key={f} d={paths[f]} fill={fillOf(id, f)} /> : null,
        )}
      </svg>
    </figure>
  );
}

/**
 * The hero: a train window at dusk with the name on the glass, set in a
 * carriage wall with a HUD and a few small things on the sill. The window
 * is server-rendered as a two-ink text still (no-JS and reduced-motion
 * view); TrainIsland swaps in the live canvas once the page is idle.
 * `caption` (role line and tagline) sits on the glass under the name.
 */
export function TrainHero({ caption }: { caption: ReactNode }) {
  return (
    <div className="hero-top train">
      <p className="train-hud train-hud--top" aria-hidden="true">
        <span>
          <b data-train-speed>98</b> km/h <span className="train-dim">·</span>{" "}
          dusk
        </span>
        <span className="train-dim">coach S3 · seat 42 · window</span>
      </p>

      <div className="train-window">
        <div className="train-glass">
          <TrainIsland>
            <Still size="wide" />
            <Still size="narrow" />
          </TrainIsland>
        </div>
        <div className="train-caption">{caption}</div>
        <LuggageTag />
      </div>

      <p className="train-hud train-hud--bottom" aria-hidden="true">
        <span>
          poles <b data-train-poles>0</b> <span className="train-dim">·</span>{" "}
          sway <b data-train-sway>0.0</b>
        </span>
        <span className="train-dim train-hint">move the pointer to lean</span>
      </p>

      <Sill />
    </div>
  );
}

/** Hangs from the window frame and swings with the carriage. */
function LuggageTag() {
  return (
    <pre className="train-tag" aria-hidden="true">
      {[
        "     │",
        " ┌───┴────────┐",
        " │ o TISS → ? │",
        " │  S. SINHA  │",
        " │ ▚▞▚▞▚▞▚▞▚▞ │",
        " └────────────┘",
      ].join("\n")}
    </pre>
  );
}

/** Small ASCII things on the window sill: ticket, chai, clock. */
function Sill() {
  return (
    <div className="train-sill" aria-hidden="true">
      <pre className="train-ticket">
        {[
          "+--------------------+-----+",
          "| ADMIT ONE  · DUSK  : S3  |",
          "| MUM --> ANYWHERE   : 42  |",
          "| ||| || |||| | |||| : ### |",
          "+--------------------+-----+",
        ].join("\n")}
      </pre>
      <pre className="train-chai">
        <span className="train-steam">
          <i>~</i>
          <i>)</i>
          <i>~</i>
        </span>
        {["", "", " .---.", " |~~~|)", " |___|", " chai"].join("\n")}
      </pre>
      <pre className="train-clock">
        {"[ 18"}
        <span className="train-colon">:</span>
        {"42 "}
        <span className="train-spin">
          <span>{"|/-\\"}</span>
        </span>
        {" ]"}
      </pre>
    </div>
  );
}

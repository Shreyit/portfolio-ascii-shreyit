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
 * carriage wall with a HUD, and under it a fold-down table with a laptop
 * and a few small things on it. The window is server-rendered as a
 * two-ink text still (no-JS and reduced-motion view); TrainIsland swaps in
 * the live canvas once the page is idle. `caption` (role line and tagline)
 * sits on the glass under the name; `screen` (the interactive terminal)
 * runs on the laptop.
 */
export function TrainHero({
  caption,
  screen,
}: {
  caption: ReactNode;
  screen: ReactNode;
}) {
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

      <Table screen={screen} />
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

/**
 * The fold-down table under the window: a laminate top with its edge and
 * hinge brackets, a laptop whose screen runs the live terminal, and the
 * ticket, clock and chai around it. All of it is decoration except what is
 * on the screen.
 */
function Table({ screen }: { screen: ReactNode }) {
  return (
    <div className="train-table">
      <div className="train-table-top">
        <div className="train-props train-props--left" aria-hidden="true">
          <pre className="train-ticket">
            {[
              "+--------------------+-----+",
              "| ADMIT ONE  · DUSK  : S3  |",
              "| MUM --> ANYWHERE   : 42  |",
              "| ||| || |||| | |||| : ### |",
              "+--------------------+-----+",
            ].join("\n")}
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

        <Laptop screen={screen} />

        <div className="train-props train-props--right" aria-hidden="true">
          <pre className="train-chai">
            <span className="train-steam">
              <i>~</i>
              <i>)</i>
              <i>~</i>
            </span>
            {["", "", " .---.", " |~~~|)", " |___|", " chai"].join("\n")}
          </pre>
        </div>
      </div>
      <div className="train-table-edge" aria-hidden="true">
        <span className="train-table-bracket" />
        <span className="train-table-bracket" />
      </div>
    </div>
  );
}

interface Key {
  label: string;
  /** Width in key units (default 1). */
  w?: number;
}

const keys = (labels: string): Key[] =>
  labels.split(" ").map((label) => ({ label }));

/** A compact laptop layout in tiny caps, with the odd wide key. */
const KEY_ROWS: Key[][] = [
  [
    { label: "esc" },
    ...keys("1 2 3 4 5 6 7 8 9 0 - ="),
    { label: "⌫", w: 1.6 },
  ],
  [{ label: "⇥", w: 1.5 }, ...keys("q w e r t y u i o p [ ]"), { label: "\\" }],
  [
    { label: "⇪", w: 1.8 },
    ...keys("a s d f g h j k l ; '"),
    { label: "↵", w: 1.8 },
  ],
  [
    { label: "⇧", w: 2.3 },
    ...keys("z x c v b n m , . /"),
    { label: "⇧", w: 2.3 },
  ],
  [...keys("fn ⌃ ⌥ ⌘"), { label: "", w: 5.6 }, ...keys("⌘ ⌥ ← ↓ →")],
];

/**
 * A laptop drawn in CSS and tiny key caps: a flat, dark screen bezel (kept
 * square-on so the terminal stays crisp) on a thin hinge, and a keyboard
 * deck tilted back in perspective. Only the screen's contents are real.
 */
function Laptop({ screen }: { screen: ReactNode }) {
  return (
    <div className="laptop">
      <div className="laptop-lid">
        <span className="laptop-cam" aria-hidden="true" />
        <div className="laptop-screen">{screen}</div>
      </div>
      <div className="laptop-base" aria-hidden="true">
        <div className="laptop-deck">
          <div className="laptop-keys">
            {KEY_ROWS.map((row, r) => (
              <div key={r} className="laptop-row">
                {row.map((key, k) => (
                  <span
                    key={k}
                    className="laptop-key"
                    style={{ flexGrow: key.w ?? 1 }}
                  >
                    {key.label}
                  </span>
                ))}
              </div>
            ))}
          </div>
          <span className="laptop-pad" />
        </div>
      </div>
    </div>
  );
}

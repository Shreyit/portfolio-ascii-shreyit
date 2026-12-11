import type { CSSProperties, ReactNode } from "react";
import { AsciiGrid } from "@/components/ascii/engine/grid";
import { FairyLights, Lamp, Shelves, StickyNote } from "./DeskDecor";
import { DeskIsland } from "./DeskIsland";
import { KEYBOARD } from "./keyboard-layout";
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
 * carriage wall with a HUD, and under it a fold-down table with a floating
 * terminal window and a few small things on it. The train window is
 * server-rendered as a
 * two-ink text still (no-JS and reduced-motion view); TrainIsland swaps in
 * the live canvas once the page is idle. `caption` (role line and tagline)
 * sits on the glass under the name; `screen` (the interactive terminal)
 * runs in the window.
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
 * The desk under the window: fairy lights strung along the carriage wall,
 * book shelves either side of a monitor, and a table top in front with its
 * edge and hinge brackets. The monitor's screen runs one floating
 * Hyprland-style terminal window (with a slim bar above it) with the live
 * terminal in it. All of it is decoration except what is in the window.
 */
function Table({ screen }: { screen: ReactNode }) {
  return (
    <div className="train-table">
      <FairyLights />
      <Desk screen={screen} />
      <div className="train-table-edge" aria-hidden="true">
        <span className="train-table-bracket" />
        <span className="train-table-bracket" />
      </div>
    </div>
  );
}

/**
 * The desk: on the wall, a soft bias light behind the monitor and shelves
 * either side; the monitor on a slim stand, a sticky note on its bezel,
 * its screen running the Hyprland desktop with the live terminal; on the
 * table, a 75% mechanical keyboard in Rosé Pine Moon caps and a mouse on a
 * small pad, laid flat in perspective, between a lamp with the train
 * ticket and a pour-over brewing coffee. The keys are addressed by
 * KeyboardEvent.code (data-key) so DeskIsland can press them as the
 * visitor types. Everything but the window is aria-hidden.
 */
function Desk({ screen }: { screen: ReactNode }) {
  return (
    <div className="desk" data-desk>
      <span className="desk-bias" aria-hidden="true" />
      <span className="desk-surface" aria-hidden="true" />
      <Shelves side="left" />
      <div className="monitor">
        <div className="monitor-panel">
          <div className="monitor-screen">
            <HyprWindow screen={screen} />
          </div>
          <span className="monitor-led" aria-hidden="true" />
          <StickyNote />
        </div>
        <div className="monitor-stand" aria-hidden="true">
          <span className="monitor-neck" />
          <span className="monitor-foot" />
        </div>
      </div>
      <Shelves side="right" />
      <div className="train-props train-props--left" aria-hidden="true">
        <Lamp />
        <pre className="train-ticket">
          {[
            "+--------------------+-----+",
            "| ADMIT ONE  · DUSK  : S3  |",
            "| MUM --> ANYWHERE   : 42  |",
            "| ||| || |||| | |||| : ### |",
            "+--------------------+-----+",
          ].join("\n")}
        </pre>
      </div>
      <div className="desk-front" aria-hidden="true">
        <div className="desk-plane">
          <Keyboard />
          <div className="desk-pad">
            <span className="desk-mouse">
              <i className="desk-mouse-wheel" />
            </span>
          </div>
        </div>
      </div>
      <div className="train-props train-props--right" aria-hidden="true">
        <Brew />
      </div>
      <DeskIsland />
    </div>
  );
}

/** The 75% board: a dark case, a plate, keycaps placed on a quarter-unit grid. */
function Keyboard() {
  return (
    <div className="kb">
      <div className="kb-plate">
        {KEYBOARD.map((row, r) =>
          row.map((key) => (
            <span
              key={key.code}
              className={`kb-key kb-key--${key.tone}`}
              data-key={key.code}
              data-char={key.char}
              style={{
                gridColumn: `${key.col} / span ${Math.round(key.w * 4)}`,
                gridRow: r === 0 ? 1 : r + 2,
              }}
            >
              {key.label}
            </span>
          )),
        )}
        <span className="kb-knob" />
      </div>
    </div>
  );
}

/**
 * One floating window in the style of a Hyprland desktop (as in Omarchy):
 * a slim bar with workspaces, a clock and status glyphs, then the window
 * itself: rounded, a two-colour gradient border, no titlebar. Only the
 * terminal inside is real; the window keeps its Rosé Pine Moon palette in
 * both themes.
 */
function HyprWindow({ screen }: { screen: ReactNode }) {
  return (
    <div className="hypr">
      <div className="hypr-bar" aria-hidden="true">
        <span className="hypr-ws">
          <b>1</b>
          <span>2</span>
          <span>3</span>
        </span>
        <span className="hypr-time">thu 18:42</span>
        <span className="hypr-status">
          <span>wifi</span>
          <span>[||||·] 82%</span>
        </span>
      </div>
      <div className="hypr-win">
        <span className="hypr-mark" aria-hidden="true">
          alacritty
        </span>
        {screen}
      </div>
    </div>
  );
}

/**
 * A pour-over dripping into a mug of coffee, steam rising past the cone,
 * with a Homebrew install that loops beside it. CSS-only animation.
 */
function Brew() {
  return (
    <div className="train-brew">
      <pre className="train-coffee">
        <span className="train-coaster" />
        <span className="train-drip">
          <i>&apos;</i>
          <i>.</i>
          <i>&apos;</i>
        </span>
        <span className="train-steam">
          <i>~</i>
          <i>)</i>
          <i>~</i>
        </span>
        {[
          " \\~~~~~~~/",
          "  \\:::::/",
          "   \\___/",
          "    |_|",
          "",
          " .-------.",
          " |~~~~~~~|_",
          " |       | )",
          " |       |/",
          " '-------'",
        ].join("\n")}
      </pre>
      <pre className="train-brewlog">
        <span className="train-brewlog-cmd">$ brew install coffee</span>
        {"\n==> Pouring coffee-1.0\n"}
        <span className="train-bar">
          <span>{"#".repeat(20)}</span>
        </span>{" "}
        <span className="train-pct">
          <span>{"  0% 10% 20% 30% 40% 50% 60% 70% 80% 90%100%"}</span>
        </span>
      </pre>
    </div>
  );
}

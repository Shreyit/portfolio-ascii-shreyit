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
 * The fold-down table under the window: a laminate top with its edge and
 * hinge brackets, an RGB gaming laptop whose screen runs one floating
 * Hyprland-style terminal window (with a slim bar above it) with the live
 * terminal in it, and the ticket, clock and a pour-over brewing coffee
 * around it. All of it is decoration except what is in the window.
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
          <Brew />
        </div>
      </div>
      <div className="train-table-edge" aria-hidden="true">
        <span className="train-table-bracket" />
        <span className="train-table-bracket" />
      </div>
    </div>
  );
}

/** Keyboard rows: legend, width in key units (default 1), and a flag. */
type Key = readonly [label: string, units?: number, kind?: "wasd"];
const KEY_ROWS: readonly (readonly Key[])[] = [
  [
    ["esc"],
    ...Array.from({ length: 12 }, (_, i) => [`f${i + 1}`] as const),
    ["del"],
  ],
  [["`"], ..."1234567890-=".split("").map((k) => [k] as const), ["bksp", 2]],
  [
    ["tab", 1.5],
    ["q"],
    ["w", 1, "wasd"],
    ..."ertyuiop[]".split("").map((k) => [k] as const),
    ["\\", 1.5],
  ],
  [
    ["caps", 1.75],
    ["a", 1, "wasd"],
    ["s", 1, "wasd"],
    ["d", 1, "wasd"],
    ..."fghjkl;'".split("").map((k) => [k] as const),
    ["enter", 2.25],
  ],
  [
    ["shift", 2.25],
    ..."zxcvbnm,./".split("").map((k) => [k] as const),
    ["shift", 2.75],
  ],
  [
    ["ctrl", 1.25],
    ["fn", 1.25],
    ["\u2756", 1.25],
    ["alt", 1.25],
    ["", 4.5],
    ["alt", 1.25],
    ["ctrl", 1.25],
    ["\u25c2"],
    ["\u25b4\u25be"],
    ["\u25b8"],
  ],
];

/**
 * An RGB gaming laptop: a flat, crisp lid whose screen shows the desktop
 * (a dark grid wallpaper) with the Hyprland window on it, and a keyboard
 * deck tipped back in perspective with a rainbow wave running under the
 * keys, a light bar on its front edge and a glow on the table under it.
 * Everything but the screen's window is aria-hidden decoration.
 */
function Laptop({ screen }: { screen: ReactNode }) {
  return (
    <div className="laptop">
      <span className="laptop-underglow" aria-hidden="true" />
      <div className="laptop-lid">
        <span className="laptop-cam" aria-hidden="true" />
        <div className="laptop-screen">
          <HyprWindow screen={screen} />
        </div>
        <span className="laptop-badge" aria-hidden="true">
          <i />
        </span>
      </div>
      <div className="laptop-base" aria-hidden="true">
        <div className="laptop-hinge" />
        <div className="laptop-deck">
          <div className="laptop-kb">
            {KEY_ROWS.map((row, r) => (
              <div key={r} className="laptop-row">
                {row.map(([label, units = 1, kind], k) => (
                  <span
                    key={k}
                    className={
                      kind ? "laptop-key laptop-key--wasd" : "laptop-key"
                    }
                    style={{ flexGrow: units }}
                  >
                    {label}
                  </span>
                ))}
              </div>
            ))}
            <span className="laptop-wave" />
          </div>
          <span className="laptop-pad" />
          <span className="laptop-front" />
        </div>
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
        {"\n==> Pouring\n    coffee--1.0.bottle.tar.gz\n"}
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

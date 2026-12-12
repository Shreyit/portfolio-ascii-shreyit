import type { CSSProperties } from "react";
import { SHELVES, bulbs, wirePath, type ShelfItem } from "./desk-decor";

/**
 * The cosy things round the desk, all decoration (aria-hidden) and all
 * server-rendered CSS and DOM: wall shelves of books either side of the
 * monitor, a string of fairy lights draped over them, a lamp on the table
 * and a sticky note on the bezel. No client code.
 */

const WIRE = wirePath();
const BULBS = bulbs();

/** Warm bulbs on a thin wire, sagging between pins along the wall. */
export function FairyLights() {
  return (
    <div className="fairy" aria-hidden="true">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
        <path d={WIRE} />
      </svg>
      {BULBS.map((bulb, i) => (
        <i
          key={i}
          className={`fairy-bulb fairy-bulb--${bulb.tone}`}
          style={
            {
              left: `${bulb.x}%`,
              top: `${bulb.y}%`,
              "--d": `${bulb.delay}s`,
              "--p": `${bulb.period}s`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

/** Three wall-mounted shelves on one side of the monitor. */
export function Shelves({ side }: { side: "left" | "right" }) {
  return (
    <div className={`shelves shelves--${side}`} aria-hidden="true">
      {SHELVES[side].map((row, i) => {
        // The left side lays out right to left (towards the monitor first),
        // so books that do not fit drop off its outer edge.
        const items = side === "left" ? [...row].reverse() : row;
        return (
          <div className="shelf" key={i}>
            <div className="shelf-bay">
              {items.map((item, k) => (
                <ShelfThing key={k} item={item} />
              ))}
            </div>
            <span className="shelf-plank" />
          </div>
        );
      })}
    </div>
  );
}

function ShelfThing({ item }: { item: ShelfItem }) {
  switch (item.kind) {
    case "book": {
      const { title, h, w, tone, lean } = item.book;
      return (
        <span
          className={`book book--${tone}${lean ? ` book--lean${lean > 0 ? " book--lean-r" : ""}` : ""}`}
          style={
            {
              "--h": h,
              "--w": `${w}rem`,
              "--lean": lean ? `${lean}deg` : undefined,
            } as CSSProperties
          }
        >
          <span className="book-title">{title}</span>
        </span>
      );
    }
    case "bookend":
      return <span className="bookend" />;
    case "plant":
      return (
        <span className="plant">
          <span className="plant-leaves">
            <i />
            <i />
            <i />
            <i />
            <i />
          </span>
          <span className="plant-pot" />
        </span>
      );
    case "frame":
      return (
        <span className="frame">
          <span className="frame-art" />
        </span>
      );
    case "cat":
      return (
        <pre className="shelf-cat">
          {[" /\\_/\\", "( o.o )", " > ^ <"].join("\n")}
        </pre>
      );
    case "clock":
      return (
        <pre className="train-clock">
          {"18"}
          <span className="train-colon">:</span>
          {"42 "}
          <span className="train-spin">
            <span>{"|/-\\"}</span>
          </span>
        </pre>
      );
    case "stack":
      return (
        <span className="stack">
          {item.titles.map((t) => (
            <span key={t} className="stack-book">
              {t}
            </span>
          ))}
        </span>
      );
  }
}

/** A small table lamp throwing a warm pool on the table. */
export function Lamp() {
  return (
    <span className="lamp" aria-hidden="true">
      <span className="lamp-pool" />
      <span className="lamp-shade" />
      <span className="lamp-stem" />
      <span className="lamp-base" />
    </span>
  );
}

/** A sticky note on the monitor's bezel. */
export function StickyNote() {
  return (
    <span className="sticky" aria-hidden="true">
      ship it
      <br />
      <small>(today)</small>
    </span>
  );
}

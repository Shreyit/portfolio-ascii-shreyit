import { roman, seededRng } from "./deck";

// Dotted strokes: a zero-length dash with a round cap draws one dot per gap.
const dots = (gap: number) => ({
  strokeDasharray: `0 ${gap}`,
  strokeLinecap: "round" as const,
});

/**
 * The card back, defined once as an SVG symbol and stamped onto every card
 * with <use>: a dotted dial holding a crescent with an open eye, a crow
 * perched beneath it.
 */
export function EmblemDefs({ id }: { id: string }) {
  const ticks = Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * Math.PI * 2;
    const r1 = i % 2 ? 20.5 : 19.6;
    return (
      <line
        key={i}
        x1={30 + Math.sin(a) * r1}
        y1={44 - Math.cos(a) * r1}
        x2={30 + Math.sin(a) * 22}
        y2={44 - Math.cos(a) * 22}
      />
    );
  });
  return (
    <svg
      width="0"
      height="0"
      aria-hidden="true"
      style={{ position: "absolute" }}
    >
      <defs>
        <pattern
          id={`${id}-grain`}
          width="2.4"
          height="2.4"
          patternUnits="userSpaceOnUse"
        >
          <circle cx="1.2" cy="1.2" r="0.42" fill="currentColor" />
        </pattern>
        <pattern
          id={`${id}-fine`}
          width="3.6"
          height="3.6"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <circle cx="1.8" cy="1.8" r="0.32" fill="currentColor" />
        </pattern>
        <mask id={`${id}-moon`}>
          <circle cx="30" cy="44" r="14" fill="#fff" />
          <circle cx="35.5" cy="40.5" r="12.4" fill="#000" />
        </mask>
        <symbol id={id} viewBox="0 0 60 100">
          <rect width="60" height="100" fill="var(--deck-back)" />
          <rect
            width="60"
            height="100"
            fill={`url(#${id}-fine)`}
            opacity="0.22"
          />
          <g fill="none" stroke="var(--deck-ink)">
            <rect
              x="3"
              y="3"
              width="54"
              height="94"
              rx="2.5"
              strokeWidth="1.1"
              {...dots(2.1)}
            />
            <rect
              x="5.5"
              y="5.5"
              width="49"
              height="89"
              rx="1.5"
              strokeWidth="0.35"
              opacity="0.55"
            />
            {/* the dial */}
            <circle cx="30" cy="44" r="23.5" strokeWidth="0.9" {...dots(1.9)} />
            <g strokeWidth="0.45" opacity="0.8">
              {ticks}
            </g>
            <circle
              cx="30"
              cy="44"
              r="17"
              strokeWidth="0.6"
              opacity="0.6"
              {...dots(1.4)}
            />
          </g>
          {/* crescent, filled with a dot screen */}
          <rect
            x="14"
            y="28"
            width="32"
            height="32"
            fill={`url(#${id}-grain)`}
            color="var(--deck-ink)"
            mask={`url(#${id}-moon)`}
          />
          {/* the eye */}
          <g stroke="var(--deck-ink)" fill="none">
            <path
              d="M21.5 45.5 Q30 37.5 38.5 45.5 Q30 53.5 21.5 45.5 Z"
              strokeWidth="0.9"
              {...dots(1.5)}
            />
            <g strokeWidth="0.5" opacity="0.7" {...dots(1.3)}>
              <path d="M30 39.3 V35.8" />
              <path d="M25 40.6 L23.4 37.6" />
              <path d="M35 40.6 L36.6 37.6" />
            </g>
          </g>
          <circle cx="30" cy="45.5" r="3.4" fill="var(--deck-ink)" />
          <circle cx="30" cy="45.5" r="1.3" fill="var(--deck-back)" />
          <circle cx="31" cy="44.6" r="0.45" fill="var(--deck-ink)" />
          {/* stars */}
          <g fill="var(--deck-glint)">
            <circle cx="12" cy="13" r="0.7" />
            <circle cx="48" cy="12" r="0.5" />
            <circle cx="9" cy="70" r="0.45" />
            <circle cx="51" cy="64" r="0.6" />
            <path d="M30 9.5 l0.9 2.2 2.2 0.9 -2.2 0.9 -0.9 2.2 -0.9 -2.2 -2.2 -0.9 2.2 -0.9 Z" />
          </g>
          {/* the crow on its perch */}
          <path
            d="M21.5 84.5 L25.6 80.4 C26.8 77.2 29.6 75.6 32.8 75.6 C34.4 74.1 36.6 74.1 37.6 75.4 L40.4 76.2 L37.7 77 C37.5 78.8 36 80.6 33.5 81.6 L28.6 82.6 Z"
            fill="var(--deck-ink)"
          />
          <circle cx="35.9" cy="75.9" r="0.42" fill="var(--deck-back)" />
          <g stroke="var(--deck-ink)" strokeWidth="0.5">
            <path d="M31 82.4 V85.2 M33.4 81.9 L33.9 85.2" />
          </g>
          <path
            d="M16 85.4 H44"
            stroke="var(--deck-ink)"
            strokeWidth="0.8"
            opacity="0.7"
            {...dots(1.6)}
          />
          <g fill="var(--deck-ink)" opacity="0.8">
            <circle cx="26" cy="91" r="0.55" />
            <circle cx="30" cy="91" r="0.8" />
            <circle cx="34" cy="91" r="0.55" />
          </g>
        </symbol>
      </defs>
    </svg>
  );
}

const STARS = (() => {
  const rng = seededRng(11);
  return Array.from({ length: 70 }, () => {
    const a = rng() * Math.PI * 2;
    const r = 18 + rng() * 80;
    return {
      x: Math.round(Math.cos(a) * r * 10) / 10,
      y: Math.round(Math.sin(a) * r * 10) / 10,
      s: rng() < 0.12 ? 0.7 : 0.35,
    };
  });
})();

/** The table: concentric dotted rings, twelve numerals and loose stars. */
export function Dial() {
  const labels = Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2;
    return {
      text: roman(i + 1),
      x: Math.round(Math.sin(a) * 86 * 10) / 10,
      y: Math.round(-Math.cos(a) * 86 * 10) / 10,
      rot: (i / 12) * 360,
    };
  });
  const ticks = Array.from({ length: 72 }, (_, i) => {
    const a = (i / 72) * Math.PI * 2;
    const long = i % 6 === 0;
    const r1 = long ? 74 : 77;
    return (
      <line
        key={i}
        x1={Math.round(Math.sin(a) * r1 * 10) / 10}
        y1={Math.round(-Math.cos(a) * r1 * 10) / 10}
        x2={Math.round(Math.sin(a) * 79 * 10) / 10}
        y2={Math.round(-Math.cos(a) * 79 * 10) / 10}
      />
    );
  });
  return (
    <svg viewBox="-100 -100 200 200" aria-hidden="true">
      <g fill="none" stroke="currentColor">
        <circle r="97" strokeWidth="0.5" {...dots(2.2)} />
        <circle r="92" strokeWidth="0.25" opacity="0.6" />
        <circle r="80" strokeWidth="0.3" opacity="0.7" />
        <g strokeWidth="0.35" opacity="0.8">
          {ticks}
        </g>
        <circle r="56" strokeWidth="0.4" opacity="0.6" {...dots(1.8)} />
        <circle r="30" strokeWidth="0.3" opacity="0.4" />
      </g>
      <g fill="currentColor" fontSize="5.4" textAnchor="middle">
        {labels.map((l) => (
          <text
            key={l.text}
            x={l.x}
            y={l.y}
            dominantBaseline="middle"
            transform={`rotate(${l.rot} ${l.x} ${l.y})`}
          >
            {l.text}
          </text>
        ))}
      </g>
      <g fill="currentColor">
        {STARS.map((s, i) => (
          <circle key={i} cx={s.x} cy={s.y} r={s.s} opacity={0.5 + s.s / 2} />
        ))}
      </g>
    </svg>
  );
}

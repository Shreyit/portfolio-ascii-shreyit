import type { CSSProperties } from "react";

// Small terminal cards orbiting the avatar, each a real number from the
// work (see content/projects.ts and content/research.ts). Positioned and
// tilted in 3D by CSS from --hero-look (pointer) and --hero-scroll.
const CARDS = [
  {
    path: "nyc-taxi.ml",
    label: "trip MAE",
    value: "4.63 min",
    bars: [3, 5, 4, 7, 6, 9, 8],
  },
  {
    path: "nainital.tvi",
    label: "irritation idx",
    value: "RII 1.46",
    bars: [2, 4, 7, 5, 6, 4, 3],
  },
  {
    path: "habitat.maxent",
    label: "test AUC",
    value: "0.907",
    bars: [4, 6, 7, 8, 8, 9, 9],
  },
  {
    path: "egypt.co2",
    label: "2016-19",
    value: "-1.5%/yr",
    bars: [8, 9, 8, 7, 6, 6, 5],
  },
  {
    path: "rinn.risk",
    label: "ROC-AUC",
    value: "0.89",
    bars: [2, 3, 5, 6, 8, 8, 9],
  },
] as const;

// Slot per card: x/y in % of the stage, depth in px, tilt in deg.
const SLOTS = [
  { x: -10, y: 10, z: 120, r: 14 },
  { x: 62, y: 4, z: 60, r: -12 },
  { x: -14, y: 50, z: 40, r: 10 },
  { x: 66, y: 42, z: 140, r: -16 },
  { x: 54, y: 78, z: 90, r: -8 },
];

export function HeroCards() {
  return (
    <div className="hero-cards" aria-hidden="true">
      {CARDS.map((card, i) => {
        const slot = SLOTS[i]!;
        const style = {
          "--cx": `${slot.x}%`,
          "--cy": `${slot.y}%`,
          "--cz": `${slot.z}px`,
          "--cr": `${slot.r}deg`,
          "--ci": i,
        } as CSSProperties;
        return (
          <div key={card.path} className="hero-card" style={style}>
            <span className="hero-card-path">~/{card.path}</span>
            <span className="hero-card-value">{card.value}</span>
            <span className="hero-card-label">{card.label}</span>
            <span className="hero-card-bars">
              {card.bars.map((h, j) => (
                <i key={j} style={{ "--h": h } as CSSProperties} />
              ))}
            </span>
          </div>
        );
      })}
    </div>
  );
}

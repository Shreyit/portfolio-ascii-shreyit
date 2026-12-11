import { TECH_ICONS } from "./tech-icons";

/** Relative luminance of a #rrggbb colour, 0..1. */
function luminance(hex: string): number {
  const n = parseInt(hex, 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}

/**
 * A technology's brand mark, in its brand colour. Marks too dark for the
 * night page (Next.js, pandas) take the text colour instead; very light
 * ones (DuckDB) are flagged so the light theme can ink them.
 */
export function TechIcon({
  name,
  className,
}: {
  name: string;
  className?: string;
}) {
  const icon = TECH_ICONS[name];
  if (!icon) return null;
  const lum = luminance(icon.hex);
  const color = lum < 0.06 ? "currentColor" : `#${icon.hex}`;
  return (
    <svg
      viewBox="0 0 24 24"
      width="1em"
      height="1em"
      aria-hidden="true"
      focusable="false"
      className={className}
      data-light-mark={lum > 0.6 ? "" : undefined}
      style={{ color }}
    >
      <path fill="currentColor" d={icon.path} />
    </svg>
  );
}

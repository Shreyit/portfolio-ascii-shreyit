export function HeroHeading() {
  return (
    <div className="hero-heading">
      {/* The ASCII art above is the visual name; the heading stays the
          real, readable title for search engines and screen readers. */}
      <h1 className="visually-hidden">Shreyit Sinha</h1>
      <p className="hero-role" aria-hidden="true">
        <span className="t-prompt">&gt;</span> analytics · sustainability ·
        engineering
        <span className="terminal-cursor terminal-cursor--blink">_</span>
      </p>
    </div>
  );
}

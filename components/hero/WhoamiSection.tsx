import { PortraitArt } from "./PortraitArt";

/**
 * The last stop before the footer: the live avatar, which steps through its
 * render modes as this section scrolls by, beside a short hello.
 */
export function WhoamiSection() {
  return (
    <section
      id="whoami"
      className="content-section whoami"
      aria-labelledby="whoami-heading"
    >
      <h2 id="whoami-heading">~/whoami</h2>
      <div className="whoami-body">
        <div className="whoami-portrait">
          <PortraitArt />
        </div>
        <div className="whoami-text">
          <p className="whoami-prompt">
            <span className="t-prompt">$</span> whoami
          </p>
          <p>
            Shreyit Sinha. Analytics, sustainability and a bit of engineering,
            usually somewhere between a dataset and a field site.
          </p>
          <p className="whoami-hint">
            scroll to change the render mode · click the portrait to skip one
          </p>
          <p>
            <a href="#contact">say hello ↓</a>
          </p>
        </div>
      </div>
    </section>
  );
}

/**
 * Marks big decorated blocks (hero, scene interludes, lab panels) with
 * `data-offscreen` while they are out of view, so CSS pauses their
 * animations (see globals.css). Returns a cleanup.
 */
export function startOffscreenPause(
  selector = ".train, .interlude, .lab-section, .arcade, .map-sheet",
): () => void {
  if (typeof IntersectionObserver === "undefined") return () => {};
  const observer = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) e.target.removeAttribute("data-offscreen");
        else e.target.setAttribute("data-offscreen", "");
      }
    },
    { rootMargin: "200px 0px" },
  );
  const targets = document.querySelectorAll(selector);
  targets.forEach((el) => observer.observe(el));
  return () => {
    observer.disconnect();
    targets.forEach((el) => el.removeAttribute("data-offscreen"));
  };
}

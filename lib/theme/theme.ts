// Always-loaded theme plumbing: kept tiny, since the header toggle and the
// pre-paint script both depend on it. The transition lives in ./transition
// and loads on the first toggle.

export type Theme = "dark" | "light";

export const THEME_STORAGE_KEY = "theme";

/** Browser chrome colour per theme (matches --bg). */
export const THEME_COLORS: Record<Theme, string> = {
  dark: "#06070b",
  light: "#f4f1ea",
};

/** A saved choice wins; otherwise follow the system preference. */
export function resolveTheme(
  stored: string | null | undefined,
  prefersLight: boolean,
): Theme {
  if (stored === "light" || stored === "dark") return stored;
  return prefersLight ? "light" : "dark";
}

// Runs in <head> before first paint, so the page never flashes the wrong
// theme. Mirrors resolveTheme.
export const THEME_INIT_SCRIPT = `try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: light)").matches?"light":"dark";document.documentElement.dataset.theme=t}catch(e){document.documentElement.dataset.theme="dark"}`;

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

/** Points <html> and the browser chrome at `theme`. */
export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  document
    .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    .forEach((meta) => {
      meta.content = THEME_COLORS[theme];
    });
}

export function storedTheme(): string | null {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function storeTheme(theme: Theme): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Not persisted; the system preference applies next visit.
  }
}

/** Subscribes to data-theme changes on <html> (useSyncExternalStore). */
export function subscribeTheme(cb: () => void): () => void {
  const observer = new MutationObserver(cb);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  return () => observer.disconnect();
}

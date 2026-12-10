import { describe, expect, it, vi } from "vitest";
import { THEME_INIT_SCRIPT, resolveTheme } from "./theme";

describe("resolveTheme", () => {
  it("prefers a saved choice over the system", () => {
    expect(resolveTheme("light", false)).toBe("light");
    expect(resolveTheme("dark", true)).toBe("dark");
  });

  it("falls back to the system preference", () => {
    expect(resolveTheme(null, true)).toBe("light");
    expect(resolveTheme(null, false)).toBe("dark");
    expect(resolveTheme(undefined, true)).toBe("light");
  });

  it("ignores junk in storage", () => {
    expect(resolveTheme("sepia", true)).toBe("light");
    expect(resolveTheme("", false)).toBe("dark");
  });
});

describe("THEME_INIT_SCRIPT", () => {
  const run = (stored: string | null, prefersLight: boolean) => {
    delete document.documentElement.dataset.theme;
    if (stored === null) localStorage.removeItem("theme");
    else localStorage.setItem("theme", stored);
    vi.stubGlobal("matchMedia", () => ({ matches: prefersLight }));
    new Function(THEME_INIT_SCRIPT)();
    vi.unstubAllGlobals();
    return document.documentElement.dataset.theme;
  };

  it("mirrors resolveTheme", () => {
    for (const stored of [null, "light", "dark", "junk"]) {
      for (const prefersLight of [true, false]) {
        expect(run(stored, prefersLight)).toBe(
          resolveTheme(stored, prefersLight),
        );
      }
    }
  });
});

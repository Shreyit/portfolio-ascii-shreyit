"use client";

import { useEffect, useSyncExternalStore } from "react";
import { loadSound } from "@/lib/sound/lazy";
import styles from "@/lib/sound/SoundToggle.module.css";
import {
  applyTheme,
  currentTheme,
  resolveTheme,
  storeTheme,
  storedTheme,
  subscribeTheme,
  type Theme,
} from "./theme";

const serverTheme = (): Theme => "dark";
let running = false;

export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribeTheme, currentTheme, serverTheme);

  useEffect(() => {
    // Sync the browser chrome, and follow the system until a choice is saved.
    applyTheme(currentTheme());
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => {
      if (!storedTheme()) applyTheme(resolveTheme(null, media.matches));
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  const toggle = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (running) return;
    const next: Theme = theme === "dark" ? "light" : "dark";
    storeTheme(next);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      applyTheme(next);
      return;
    }
    // Keyboard clicks have no pointer position: start at the button.
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX || box.left + box.width / 2;
    const y = event.clientY || box.top + box.height / 2;
    running = true;
    void loadSound()
      .then((s) => s.sfx("click"))
      .catch(() => {});
    import("./transition")
      .then((m) =>
        m.playThemeTransition({
          to: next,
          x,
          y,
          apply: () => applyTheme(next),
        }),
      )
      .catch(() => applyTheme(next))
      .finally(() => {
        running = false;
      });
  };

  return (
    <button
      type="button"
      className={styles.toggle}
      aria-label={`theme: ${theme}. Switch to ${theme === "dark" ? "light" : "dark"}`}
      onClick={toggle}
    >
      {`theme: ${theme}`}
    </button>
  );
}

"use client";

import { useEffect } from "react";
import { loadSound, soundPreference } from "./lazy";

/**
 * Browsers only start audio after a gesture. The engine loads on the
 * first one (keeping it off the first-load bundle) and unlocks; the
 * listener stays until the context is running, since Safari only resumes
 * audio inside a gesture.
 */
export function SoundUnlock() {
  useEffect(() => {
    const detach = () => {
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("keydown", unlock, true);
    };
    function unlock() {
      if (!soundPreference.getSnapshot()) return;
      void loadSound().then((s) => {
        s.unlock();
        if (s.unlocked) detach();
      });
    }
    window.addEventListener("pointerdown", unlock, true);
    window.addEventListener("keydown", unlock, true);
    return detach;
  }, []);
  return null;
}

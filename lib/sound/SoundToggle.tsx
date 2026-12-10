"use client";

import { useSyncExternalStore } from "react";
import { setSoundEnabled, soundPreference } from "./lazy";
import styles from "./SoundToggle.module.css";

export function SoundToggle() {
  const on = useSyncExternalStore(
    soundPreference.subscribe,
    soundPreference.getSnapshot,
    soundPreference.getServerSnapshot,
  );
  return (
    <button
      type="button"
      className={styles.toggle}
      aria-pressed={on}
      onClick={() => setSoundEnabled(!on)}
    >
      {on ? "sound: on" : "sound: off"}
    </button>
  );
}

// The audio engine is ~25 KB of synthesis code that nothing needs before
// the first gesture, so the always-loaded pieces (header toggle, gesture
// listener) go through this: a tiny preference store mirroring the
// engine's localStorage key, and a loader that fetches the engine once.
import type { SoundEngine } from "./engine";

const STORAGE_KEY = "sound";
const listeners = new Set<() => void>();
let engine: SoundEngine | null = null;
let loading: Promise<SoundEngine> | null = null;
const waiting = new Set<(s: SoundEngine) => void>();

function readPreference(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

let preferred: boolean | null = null;

export const soundPreference = {
  subscribe(cb: () => void): () => void {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },
  getSnapshot(): boolean {
    preferred ??= readPreference();
    return preferred;
  },
  getServerSnapshot(): boolean {
    return false;
  },
};

/** Fetches the engine once; later calls share the same promise. */
export function loadSound(): Promise<SoundEngine> {
  loading ??= import("./engine").then(({ sound }) => {
    engine = sound;
    waiting.forEach((cb) => cb(sound));
    waiting.clear();
    // Keep the light store in step with the engine from here on.
    sound.subscribe(() => {
      preferred = sound.enabled;
      listeners.forEach((cb) => cb());
    });
    return sound;
  });
  return loading;
}

/** The engine if it has already loaded, else null (no fetch). */
export function loadedSound(): SoundEngine | null {
  return engine;
}

/**
 * Runs `cb` with the engine once it has loaded (now, if it has), without
 * fetching it. Returns a cancel function.
 */
export function whenSoundLoaded(cb: (s: SoundEngine) => void): () => void {
  if (engine) {
    cb(engine);
    return () => {};
  }
  waiting.add(cb);
  return () => waiting.delete(cb);
}

/** Sets the preference, loading the engine to apply it. */
export function setSoundEnabled(on: boolean): void {
  preferred = on;
  try {
    localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
  } catch {
    // Not persisted; the default applies next visit.
  }
  listeners.forEach((cb) => cb());
  void loadSound().then((s) => {
    s.setEnabled(on);
    if (on) s.unlock();
  });
}

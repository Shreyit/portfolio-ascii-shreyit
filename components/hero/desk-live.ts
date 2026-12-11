// The desk's live part, loaded after the page is idle (see DeskIsland):
// physical key presses press the drawn keys, drawn keys type into the
// terminal when clicked, the mouse wiggles, and every press thocks.
import { loadSound } from "@/lib/sound/lazy";
import { KEYBOARD_UNITS, isHeavyKey, keyForCode } from "./keyboard-layout";

const DOWN = "is-down";
/** A key that never sees its keyup (macOS drops them while ⌘ is held). */
const STUCK_MS = 1200;
const META_TAP_MS = 160;

function isTextField(el: EventTarget | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  return (
    el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)
  );
}

function terminalInput(): HTMLInputElement | null {
  return document.querySelector<HTMLInputElement>(".hypr-win .terminal-input");
}

/** Sets a React-controlled input's value so its onChange runs. */
function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

export function attachDesk(root: HTMLElement, pending: Event[]): () => void {
  const keys = new Map<string, HTMLElement>();
  for (const el of root.querySelectorAll<HTMLElement>("[data-key]")) {
    if (el.dataset.key) keys.set(el.dataset.key, el);
  }
  const timers = new Map<string, number>();
  const mouse = root.querySelector<HTMLElement>(".desk-mouse");

  const release = (id: string) => {
    keys.get(id)?.classList.remove(DOWN);
    window.clearTimeout(timers.get(id));
    timers.delete(id);
  };
  const releaseAll = () => {
    for (const id of [...timers.keys()]) release(id);
  };
  const press = (id: string, holdMs = STUCK_MS) => {
    const el = keys.get(id);
    if (!el) return;
    el.classList.add(DOWN);
    window.clearTimeout(timers.get(id));
    timers.set(
      id,
      window.setTimeout(() => release(id), holdMs),
    );
  };

  const thock = (id: string) => {
    const el = keys.get(id);
    const col = Number(el?.style.gridColumnStart) || KEYBOARD_UNITS * 2;
    const pan = (col / (KEYBOARD_UNITS * 4) - 0.5) * 0.5;
    void loadSound().then((s) =>
      s.sfx(isHeavyKey(id) ? "thock-space" : "thock", {
        pan,
        intensity: 0.25 + Math.random() * 0.1,
      }),
    );
  };

  const onKeyDown = (event: KeyboardEvent, replayed = false) => {
    // Synthetic presses (our own click-to-type) are already drawn.
    if (!event.isTrusted && !replayed) return;
    const input = terminalInput();
    const inTerminal = event.target === input;
    // Typing in another field (the SQL editor, a form) is its own business.
    if (!inTerminal && isTextField(event.target)) return;
    const id = keyForCode(event.code);
    if (!id) return;
    // While ⌘ is held the browser swallows keyups, so taps auto-release.
    const tap = event.metaKey && !event.code.startsWith("Meta");
    press(id, replayed || tap ? META_TAP_MS : STUCK_MS);
    if (!event.repeat && inTerminal) thock(id);
  };
  const onKeyUp = (event: KeyboardEvent) => {
    const id = keyForCode(event.code);
    if (id) release(id);
    if (event.key === "Meta") releaseAll();
  };

  /** A drawn key pressed with the pointer types into the terminal. */
  const typeKey = (el: HTMLElement) => {
    const input = terminalInput();
    const id = el.dataset.key;
    if (!input || !id) return;
    const char = el.dataset.char;
    if (id === "Backspace") setInputValue(input, input.value.slice(0, -1));
    else if (["Enter", "ArrowUp", "ArrowDown", "Escape"].includes(id)) {
      input.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: id === "Escape" ? "c" : id,
          code: id,
          ctrlKey: id === "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
    } else if (char !== undefined) setInputValue(input, input.value + char);
    if (window.matchMedia("(pointer: fine)").matches) {
      input.focus({ preventScroll: true });
    }
  };

  const onPointerDown = (event: Event) => {
    const target = event.target instanceof Element ? event.target : null;
    const key = target?.closest<HTMLElement>("[data-key]");
    if (key?.dataset.key) {
      event.preventDefault();
      const id = key.dataset.key;
      press(id, STUCK_MS);
      thock(id);
      typeKey(key);
      const up = () => {
        release(id);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", up);
      };
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
      return;
    }
    if (mouse && target && mouse.contains(target)) {
      mouse.classList.remove("is-wiggling");
      // Restart the animation on a quick second click.
      void mouse.offsetWidth;
      mouse.classList.add("is-wiggling");
      void loadSound().then((s) => s.sfx("click", { pan: 0.4 }));
    }
  };
  const onWiggleEnd = () => mouse?.classList.remove("is-wiggling");
  const onHidden = () => {
    if (document.hidden) releaseAll();
  };
  const onDown = (e: KeyboardEvent) => onKeyDown(e);

  window.addEventListener("keydown", onDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", releaseAll);
  document.addEventListener("visibilitychange", onHidden);
  root.addEventListener("pointerdown", onPointerDown);
  mouse?.addEventListener("animationend", onWiggleEnd);
  root.dataset.deskReady = "true";

  // The events that woke us: show them now.
  for (const event of pending) {
    if (event.type === "keydown") onKeyDown(event as KeyboardEvent, true);
    else if (event.type === "pointerdown") onPointerDown(event);
  }

  return () => {
    releaseAll();
    window.removeEventListener("keydown", onDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", releaseAll);
    document.removeEventListener("visibilitychange", onHidden);
    root.removeEventListener("pointerdown", onPointerDown);
    mouse?.removeEventListener("animationend", onWiggleEnd);
    delete root.dataset.deskReady;
  };
}

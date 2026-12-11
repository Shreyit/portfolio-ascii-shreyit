// The desk keyboard: a 75% board, 16 units wide. Each key is addressed by
// the KeyboardEvent.code it answers to, so a physical key press can find
// its drawn twin.

export type KeyTone =
  | "alpha"
  | "mod"
  | "accent-esc"
  | "accent-enter"
  | "accent-space"
  | "accent-arrow";

export interface KeySpec {
  /** KeyboardEvent.code, also the drawn key's data-key. */
  code: string;
  label: string;
  /** Width in key units. */
  w: number;
  /** Start column in quarter units (CSS grid line, 1-based). */
  col: number;
  tone: KeyTone;
  /** Character typed into the terminal when the drawn key is clicked. */
  char?: string;
}

export const KEYBOARD_UNITS = 16;

/** A row as [code, label, width?, char?] entries; null code is a gap. */
type Entry = readonly [code: string | null, label: string, w?: number];

const F_KEYS: Entry[] = Array.from({ length: 12 }, (_, i): Entry => [
  `F${i + 1}`,
  `f${i + 1}`,
]);

const letters = (s: string): Entry[] =>
  s.split("").map((c): Entry => [`Key${c.toUpperCase()}`, c]);

const ROWS: readonly (readonly Entry[])[] = [
  [
    ["Escape", "esc"],
    [null, "", 0.25],
    ...F_KEYS.slice(0, 4),
    [null, "", 0.25],
    ...F_KEYS.slice(4, 8),
    [null, "", 0.25],
    ...F_KEYS.slice(8, 12),
    [null, "", 0.25],
    ["Delete", "del"],
  ],
  [
    ["Backquote", "`"],
    ..."1234567890".split("").map((d): Entry => [`Digit${d}`, d]),
    ["Minus", "-"],
    ["Equal", "="],
    ["Backspace", "bksp", 2],
    ["Home", "home"],
  ],
  [
    ["Tab", "tab", 1.5],
    ...letters("qwertyuiop"),
    ["BracketLeft", "["],
    ["BracketRight", "]"],
    ["Backslash", "\\", 1.5],
    ["PageUp", "pgup"],
  ],
  [
    ["CapsLock", "caps", 1.75],
    ...letters("asdfghjkl"),
    ["Semicolon", ";"],
    ["Quote", "'"],
    ["Enter", "enter", 2.25],
    ["PageDown", "pgdn"],
  ],
  [
    ["ShiftLeft", "shift", 2.25],
    ...letters("zxcvbnm"),
    ["Comma", ","],
    ["Period", "."],
    ["Slash", "/"],
    ["ShiftRight", "shift", 1.75],
    ["ArrowUp", "↑"],
    ["End", "end"],
  ],
  [
    ["ControlLeft", "ctrl", 1.25],
    ["MetaLeft", "❖", 1.25],
    ["AltLeft", "alt", 1.25],
    ["Space", "", 6.25],
    ["AltRight", "alt"],
    ["Fn", "fn"],
    ["ControlRight", "ctrl"],
    ["ArrowLeft", "←"],
    ["ArrowDown", "↓"],
    ["ArrowRight", "→"],
  ],
];

const MODS = new Set([
  "Tab",
  "CapsLock",
  "ShiftLeft",
  "ShiftRight",
  "ControlLeft",
  "ControlRight",
  "MetaLeft",
  "AltLeft",
  "AltRight",
  "Fn",
  "Backspace",
  "Delete",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

function toneOf(code: string): KeyTone {
  if (code === "Escape") return "accent-esc";
  if (code === "Enter") return "accent-enter";
  if (code === "Space") return "accent-space";
  if (code.startsWith("Arrow")) return "accent-arrow";
  if (MODS.has(code) || /^F\d+$/.test(code)) return "mod";
  return "alpha";
}

function charOf(code: string, label: string): string | undefined {
  if (code === "Space") return " ";
  if (label.length === 1 && !code.startsWith("Arrow") && code !== "MetaLeft")
    return label;
  return undefined;
}

/** The board, row by row, with each key's grid placement. */
export const KEYBOARD: readonly (readonly KeySpec[])[] = ROWS.map((row) => {
  let col = 1;
  const keys: KeySpec[] = [];
  for (const [code, label, w = 1] of row) {
    if (code) {
      const char = charOf(code, label);
      keys.push({
        code,
        label,
        w,
        col,
        tone: toneOf(code),
        ...(char === undefined ? {} : { char }),
      });
    }
    col += Math.round(w * 4);
  }
  return keys;
});

const DRAWN = new Set(KEYBOARD.flat().map((k) => k.code));

/** Codes from keys the board does not have, mapped to the nearest one. */
const ALIASES: Record<string, string> = {
  NumpadEnter: "Enter",
  NumpadAdd: "Equal",
  NumpadSubtract: "Minus",
  NumpadMultiply: "Digit8",
  NumpadDivide: "Slash",
  NumpadDecimal: "Period",
  NumpadComma: "Comma",
  NumpadEqual: "Equal",
  MetaRight: "MetaLeft",
  OSLeft: "MetaLeft",
  OSRight: "MetaLeft",
  ContextMenu: "Fn",
  IntlBackslash: "Backslash",
  IntlYen: "Backslash",
  IntlRo: "Slash",
  Insert: "Delete",
  PrintScreen: "Delete",
  F13: "Delete",
};

/**
 * The drawn key for a KeyboardEvent.code, or null when the board has
 * nothing near it (media keys, unknown codes).
 */
export function keyForCode(code: string): string | null {
  if (DRAWN.has(code)) return code;
  const numpad = /^Numpad(\d)$/.exec(code);
  if (numpad) return `Digit${numpad[1]}`;
  return ALIASES[code] ?? null;
}

/** Big keys get the deeper sound. */
export function isHeavyKey(code: string): boolean {
  return (
    code === "Space" ||
    code === "Enter" ||
    code === "Backspace" ||
    code === "ShiftLeft" ||
    code === "ShiftRight"
  );
}

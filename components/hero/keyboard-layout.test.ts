import { describe, expect, it } from "vitest";
import {
  KEYBOARD,
  KEYBOARD_UNITS,
  isHeavyKey,
  keyForCode,
} from "./keyboard-layout";

describe("the desk keyboard", () => {
  it("fills 16 units on every row below the function row", () => {
    for (const row of KEYBOARD.slice(1)) {
      const last = row[row.length - 1]!;
      expect(last.col - 1 + last.w * 4).toBe(KEYBOARD_UNITS * 4);
    }
  });

  it("draws every key once", () => {
    const codes = KEYBOARD.flat().map((k) => k.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it("maps physical keys by event.code", () => {
    for (const code of [
      "KeyA",
      "KeyZ",
      "Digit0",
      "Space",
      "Enter",
      "Backspace",
      "ShiftLeft",
      "ShiftRight",
      "ControlLeft",
      "AltRight",
      "MetaLeft",
      "ArrowUp",
      "ArrowLeft",
      "Escape",
      "Semicolon",
      "Slash",
      "Backquote",
      "F5",
    ]) {
      expect(keyForCode(code), code).toBe(code);
    }
  });

  it("maps keys the board lacks to their nearest twin", () => {
    expect(keyForCode("NumpadEnter")).toBe("Enter");
    expect(keyForCode("Numpad7")).toBe("Digit7");
    expect(keyForCode("MetaRight")).toBe("MetaLeft");
    expect(keyForCode("IntlBackslash")).toBe("Backslash");
    expect(keyForCode("AudioVolumeUp")).toBeNull();
    expect(keyForCode("")).toBeNull();
  });

  it("types characters from printable keys only", () => {
    const byCode = new Map(KEYBOARD.flat().map((k) => [k.code, k]));
    expect(byCode.get("KeyQ")?.char).toBe("q");
    expect(byCode.get("Space")?.char).toBe(" ");
    expect(byCode.get("Slash")?.char).toBe("/");
    expect(byCode.get("ShiftLeft")?.char).toBeUndefined();
    expect(byCode.get("ArrowUp")?.char).toBeUndefined();
  });

  it("gives the big keys the deeper thock", () => {
    expect(isHeavyKey("Space")).toBe(true);
    expect(isHeavyKey("Enter")).toBe(true);
    expect(isHeavyKey("KeyA")).toBe(false);
  });
});

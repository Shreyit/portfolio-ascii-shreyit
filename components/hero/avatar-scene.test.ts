import { describe, expect, it } from "vitest";
import { AVATAR_MODES, avatarLook } from "./avatar-scene";

describe("avatarLook", () => {
  it("starts in blocks, steps through modes as the hero scrolls", () => {
    expect(avatarLook(0, 0, 2).mode).toBe("blocks");
    const seen = new Set(
      [0, 0.25, 0.5, 0.75, 1].map((s) => avatarLook(s, 0, 2).mode),
    );
    expect(seen.size).toBeGreaterThan(3);
  });

  it("changes outfit past a third of the scroll, if there are two", () => {
    expect(avatarLook(0.2, 0, 2).outfit).toBe(0);
    expect(avatarLook(0.5, 0, 2).outfit).toBe(1);
    expect(avatarLook(0.5, 0, 1).outfit).toBe(0);
  });

  it("clicks advance the mode and wrap", () => {
    expect(avatarLook(0, 1, 1).mode).toBe(AVATAR_MODES[1]);
    expect(avatarLook(0, AVATAR_MODES.length, 1).mode).toBe("blocks");
  });
});

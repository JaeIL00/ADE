import { describe, expect, it } from "vitest";
import { splitterKeyDelta } from "./splitter-keys.mts";

describe("splitterKeyDelta (DS 10.5)", () => {
  it.each([
    ["ArrowRight", false, "horizontal", 16],
    ["ArrowLeft", false, "horizontal", -16],
    ["ArrowRight", true, "horizontal", 64],
    ["ArrowDown", false, "vertical", 16],
    ["ArrowUp", true, "vertical", -64],
    ["ArrowUp", false, "horizontal", null],
    ["ArrowLeft", false, "vertical", null],
    ["Enter", false, "horizontal", null],
  ] as const)("%s shift=%s %s → %s", (key, shift, orientation, delta) =>
    expect(splitterKeyDelta(key, shift, orientation)).toBe(delta),
  );
});

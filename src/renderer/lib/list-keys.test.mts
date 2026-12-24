import { describe, expect, it } from "vitest";
import { listKeyIndex } from "./list-keys.mts";

describe("listKeyIndex (목록 키보드)", () => {
  it("↑↓ 이웃, 끝에서는 멈춤", () => {
    expect(listKeyIndex("ArrowDown", 0, 3)).toBe(1);
    expect(listKeyIndex("ArrowDown", 2, 3)).toBeNull();
    expect(listKeyIndex("ArrowUp", 0, 3)).toBeNull();
  });

  it("Home·End는 처음·끝, 이미 거기면 그대로", () => {
    expect(listKeyIndex("Home", 2, 3)).toBe(0);
    expect(listKeyIndex("End", 0, 3)).toBe(2);
    expect(listKeyIndex("End", 2, 3)).toBeNull();
  });

  it("행 밖이거나 다른 키면 움직이지 않음", () => {
    expect(listKeyIndex("ArrowDown", -1, 3)).toBeNull();
    expect(listKeyIndex("Enter", 1, 3)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { chipKeyAction, entersChips } from "./chip-keys.mts";

describe("chipKeyAction (목업 07-02)", () => {
  it("←→로 칩 사이, 첫 칩 ←는 그대로, 마지막 칩 →·Esc는 입력창", () => {
    expect(chipKeyAction("ArrowLeft", 2, 3, true)).toEqual({ focus: 1, remove: false });
    expect(chipKeyAction("ArrowLeft", 0, 3, true)).toEqual({ focus: null, remove: false });
    expect(chipKeyAction("ArrowRight", 1, 3, true)).toEqual({ focus: 2, remove: false });
    expect(chipKeyAction("ArrowRight", 2, 3, true)).toEqual({ focus: "input", remove: false });
    expect(chipKeyAction("Escape", 0, 3, true)).toEqual({ focus: "input", remove: false });
  });

  it("⌫·⌦는 지우고 앞 칩으로, 첫 칩이면 다음 칩, 하나뿐이면 입력창 — 지울 수 없는 칩은 아무 일 없음", () => {
    expect(chipKeyAction("Backspace", 2, 3, true)).toEqual({ focus: 1, remove: true });
    expect(chipKeyAction("Delete", 0, 3, true)).toEqual({ focus: 1, remove: true });
    expect(chipKeyAction("Backspace", 0, 1, true)).toEqual({ focus: "input", remove: true });
    expect(chipKeyAction("Backspace", 0, 2, false)).toBeNull();
    expect(chipKeyAction("Enter", 0, 2, true)).toBeNull();
  });
});

describe("entersChips", () => {
  it("커서가 맨 앞이고 선택이 없을 때의 ←만, 칩이 있을 때만", () => {
    expect(entersChips("ArrowLeft", 0, 0, false, 2)).toBe(true);
    expect(entersChips("ArrowLeft", 3, 3, false, 2)).toBe(false);
    expect(entersChips("ArrowLeft", 0, 4, false, 2)).toBe(false);
    expect(entersChips("ArrowLeft", 0, 0, true, 2)).toBe(false);
    expect(entersChips("ArrowLeft", 0, 0, false, 0)).toBe(false);
  });
});

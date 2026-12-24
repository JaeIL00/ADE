import { describe, expect, it } from "vitest";
import { isNoopSlot, movedTo, slotOf } from "./sortable.mts";

describe("slotOf", () => {
  it("포인터보다 가운데가 앞인 항목 수", () => {
    expect(slotOf([10, 30, 50], 0)).toBe(0);
    expect(slotOf([10, 30, 50], 31)).toBe(2);
    expect(slotOf([10, 30, 50], 99)).toBe(3);
  });
});

describe("movedTo", () => {
  const ids = ["a", "b", "c", "d"];
  it("앞으로·뒤로·맨 끝으로 옮김", () => {
    expect(movedTo(ids, "c", 0)).toEqual(["c", "a", "b", "d"]);
    expect(movedTo(ids, "a", 3)).toEqual(["b", "c", "a", "d"]);
    expect(movedTo(ids, "a", 4)).toEqual(["b", "c", "d", "a"]);
  });
  it("제자리·모르는 항목은 같은 배열", () => {
    expect(movedTo(ids, "b", 1)).toBe(ids);
    expect(movedTo(ids, "b", 2)).toBe(ids);
    expect(movedTo(ids, "x", 0)).toBe(ids);
  });
  it("제자리 표시 여부", () => {
    expect(isNoopSlot(ids, "b", 1)).toBe(true);
    expect(isNoopSlot(ids, "b", 2)).toBe(true);
    expect(isNoopSlot(ids, "b", 3)).toBe(false);
  });
});

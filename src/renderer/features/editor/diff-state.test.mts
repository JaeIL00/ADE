import { describe, expect, it } from "vitest";
import {
  changePositionLabel,
  changePositionOf,
  changePositionText,
  changeRangesOf,
  diffStateOf,
} from "./diff-state.mts";

describe("diffStateOf", () => {
  it("양쪽 다 없으면 missing, 같으면 unchanged, 다르면 changed", () => {
    expect(diffStateOf({ original: null, modified: null })).toBe("missing");
    expect(diffStateOf({ original: "a", modified: "a" })).toBe("unchanged");
    expect(diffStateOf({ original: "a", modified: "b" })).toBe("changed");
    expect(diffStateOf({ original: "a", modified: null })).toBe("changed");
    expect(diffStateOf({ original: null, modified: "b" })).toBe("changed");
  });

  it("커밋·충돌 비교는 고정 사본이라 늘 changed", () => {
    expect(diffStateOf({ original: null, modified: null, commit: { hash: "h", shortHash: "h" } })).toBe("changed");
    expect(diffStateOf({ original: "a", modified: "a", conflict: true })).toBe("changed");
  });
});

describe("변경 이동 위치 (목업 04-10)", () => {
  const ranges = changeRangesOf([
    { modifiedStartLineNumber: 3, modifiedEndLineNumber: 4 },
    // 지우기만 한 변경: 10줄 뒤를 지움 → 10·11줄
    { modifiedStartLineNumber: 10, modifiedEndLineNumber: 0 },
    { modifiedStartLineNumber: 20, modifiedEndLineNumber: 20 },
  ]);

  it("커서가 든 변경 순번, 밖이면 null", () => {
    expect(changePositionOf(ranges, 4)).toEqual({ index: 1, total: 3 });
    expect(changePositionOf(ranges, 11)).toEqual({ index: 2, total: 3 });
    expect(changePositionOf(ranges, 15)).toEqual({ index: null, total: 3 });
  });

  it("글과 읽기 프로그램 이름", () => {
    expect(changePositionText({ index: 2, total: 4 })).toBe("2 / 4");
    expect(changePositionText({ index: null, total: 4 })).toBe("– / 4");
    expect(changePositionLabel({ index: 2, total: 4 })).toBe("변경 4개 중 2번째");
    expect(changePositionLabel({ index: null, total: 4 })).toBe("변경 4개");
  });
});

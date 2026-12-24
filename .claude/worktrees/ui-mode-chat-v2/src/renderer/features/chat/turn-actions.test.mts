import { describe, expect, it } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { SUMMARY_VISIBLE_ROWS, totalsOf, visibleRows } from "./turn-actions.mts";

const projectPath = (path: string): ProjectPath => path as ProjectPath;

const range = (count: number): readonly number[] => Array.from({ length: count }, (_, index) => index);

describe("visibleRows", () => {
  it("8개 이하는 전부 보임 (숨길 행이 3개 미만)", () => {
    expect(visibleRows(range(3), false)).toEqual({ shown: range(3), hidden: 0 });
    expect(visibleRows(range(8), false)).toEqual({ shown: range(8), hidden: 0 });
  });

  it("9개 이상은 앞 6개만 보이고 나머지는 숨김", () => {
    const result = visibleRows(range(50), false);
    expect(result.shown).toEqual(range(SUMMARY_VISIBLE_ROWS));
    expect(result.hidden).toBe(44);
  });

  it("펼치면 전부 보임", () => {
    expect(visibleRows(range(50), true)).toEqual({ shown: range(50), hidden: 0 });
  });
});

describe("totalsOf", () => {
  it("추가·삭제 줄 합계", () => {
    const stats = [
      { path: projectPath("a"), added: 3, deleted: 1, binary: false },
      { path: projectPath("b"), added: 2, deleted: 0, binary: false },
    ];
    expect(totalsOf(stats)).toEqual({ added: 5, deleted: 1 });
  });
});

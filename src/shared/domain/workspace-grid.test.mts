import { describe, expect, it } from "vitest";
import { GRID_MIN, gridLayoutOf, gridRowsOf } from "./workspace-grid.mts";

const WIDE = { width: 1400, height: 800 };

describe("gridLayoutOf", () => {
  it("1개면 한 칸이 화면 전체", () => {
    expect(gridLayoutOf(1, WIDE)).toEqual({ cols: 1, rows: 1, cellHeight: 800, scroll: false });
  });

  it("2개면 좌우로 꽉 채움", () => {
    expect(gridLayoutOf(2, WIDE)).toMatchObject({ cols: 2, rows: 1, cellHeight: 800, scroll: false });
  });

  it("3개면 한 줄 세 칸, 4개면 2×2 (빈칸이 많은 배치를 피함)", () => {
    expect(gridLayoutOf(3, WIDE)).toMatchObject({ cols: 3, rows: 1, scroll: false });
    expect(gridLayoutOf(4, WIDE)).toMatchObject({ cols: 2, rows: 2, scroll: false });
  });

  it("6개면 3×2, 칸 높이는 줄 수로 나눠 꽉 채움", () => {
    expect(gridLayoutOf(6, WIDE)).toEqual({ cols: 3, rows: 2, cellHeight: 394, scroll: false });
  });

  it("최소 크기로도 다 안 들어가면 세로 스크롤 (칸은 최소 크기 이상)", () => {
    const layout = gridLayoutOf(9, { width: 900, height: 700 });
    expect(layout.scroll).toBe(true);
    expect(layout.cols).toBe(2);
    expect(layout.rows).toBe(5);
    expect(layout.cellHeight).toBeGreaterThanOrEqual(GRID_MIN.height);
  });

  it("좁은 창이면 한 열", () => {
    expect(gridLayoutOf(2, { width: 500, height: 900 })).toMatchObject({ cols: 1, rows: 2, scroll: false });
  });
});

describe("gridRowsOf", () => {
  it("열 수대로 나누고 마지막 줄은 남은 것만", () => {
    expect(gridRowsOf(["a", "b", "c", "d", "e"], 2)).toEqual([["a", "b"], ["c", "d"], ["e"]]);
  });
});

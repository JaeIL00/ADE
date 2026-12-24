import { describe, expect, it } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { TREE_DIR_DRAG_TYPE, TREE_DRAG_TYPE, TREE_ITEMS_DRAG_TYPE, draggedItemsOf } from "./drag-type.mts";
import { movablePaths } from "./file-ops.mts";

const transfer = (entries: Record<string, string>) => ({
  types: Object.keys(entries),
  getData: (type: string) => entries[type] ?? "",
});

describe("여러 행 끌기 (NB)", () => {
  it("여럿을 실었으면 그 목록, 하나면 경로와 폴더 표시, 깨진 목록이면 한 경로", () => {
    const items = [
      { path: "a.ts", dir: false },
      { path: "src", dir: true },
    ];
    expect(
      draggedItemsOf(transfer({ [TREE_DRAG_TYPE]: "a.ts", [TREE_ITEMS_DRAG_TYPE]: JSON.stringify(items) })),
    ).toEqual(items);
    expect(draggedItemsOf(transfer({ [TREE_DRAG_TYPE]: "src", [TREE_DIR_DRAG_TYPE]: "" }))).toEqual([
      { path: "src", dir: true },
    ]);
    expect(draggedItemsOf(transfer({ [TREE_DRAG_TYPE]: "a.ts", [TREE_ITEMS_DRAG_TYPE]: "{oops" }))).toEqual([
      { path: "a.ts", dir: false },
    ]);
    expect(draggedItemsOf(transfer({ "text/plain": "x" }))).toEqual([]);
  });

  it("옮길 수 있는 것만, 함께 고른 폴더 안 항목은 폴더와 함께 가므로 뺌", () => {
    const p = (path: string) => path as ProjectPath;
    expect(movablePaths([p("a.ts"), p("lib"), p("lib/x.ts"), p("src/b.ts")], p("src"))).toEqual(["a.ts", "lib"]);
  });
});

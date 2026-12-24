import { describe, expect, it } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { CodeSearchFile } from "#shared/domain/code-search.mts";
import {
  type SearchRow,
  allNodeKeys,
  buildSearchTree,
  flattenSearchTree,
  locationOf,
  searchKeyEffect,
  searchMenuItems,
} from "./search-tree.mts";

const file = (path: string, lines: readonly number[]): CodeSearchFile => ({
  path: path as ProjectPath,
  count: lines.length,
  lines: lines.map((line) => ({ line, column: 1, preview: "tif", start: 0, length: 3 })),
});

const FILES = [
  file("src/renderer/a.ts", [1, 5]),
  file("src/renderer/b.ts", [2]),
  file("src/main/c.ts", [3]),
  file("README.md", [9]),
];

// 행을 "깊이 종류 이름" 문자열로
const shape = (collapsed: readonly string[] = []) =>
  flattenSearchTree(buildSearchTree(FILES), new Set(collapsed)).map(
    (row) => `${row.depth} ${row.kind} ${row.kind === "match" ? row.match.line : `${row.name}(${row.count})`}`,
  );

describe("search-tree", () => {
  it("폴더 먼저·이름 순 트리, 폴더 개수는 하위 합", () => {
    expect(shape()).toEqual([
      "0 dir src(4)",
      "1 dir main(1)",
      "2 file c.ts(1)",
      "3 match 3",
      "1 dir renderer(3)",
      "2 file a.ts(2)",
      "3 match 1",
      "3 match 5",
      "2 file b.ts(1)",
      "3 match 2",
      "0 file README.md(1)",
      "1 match 9",
    ]);
  });

  it("자식이 폴더 하나뿐이면 이름을 합친다", () => {
    const rows = flattenSearchTree(buildSearchTree([file("a/b/c/x.ts", [1])]), new Set());
    expect(rows[0]).toMatchObject({ kind: "dir", name: "a/b/c", depth: 0 });
    expect(rows[1]).toMatchObject({ kind: "file", name: "x.ts", path: "a/b/c/x.ts", depth: 1 });
  });

  it("접은 폴더·파일의 자식은 빠진다", () => {
    expect(shape(["d:src/renderer", "f:README.md"])).toEqual([
      "0 dir src(4)",
      "1 dir main(1)",
      "2 file c.ts(1)",
      "3 match 3",
      "1 dir renderer(3)",
      "0 file README.md(1)",
    ]);
  });

  it("모두 접기 key는 모든 폴더와 파일", () => {
    const tree = buildSearchTree(FILES);
    expect(flattenSearchTree(tree, new Set(allNodeKeys(tree))).map((row) => row.key)).toEqual(["d:src", "f:README.md"]);
  });

  it("키보드: → 펼침/첫 자식, ← 접기/부모, Enter는 일치 줄 열기", () => {
    const rows = flattenSearchTree(buildSearchTree(FILES), new Set(["d:src/main"]));
    expect(searchKeyEffect(rows, 1, "ArrowRight")).toEqual({ type: "toggle", index: 1 });
    expect(searchKeyEffect(rows, 0, "ArrowRight")).toEqual({ type: "focus", index: 1 });
    expect(searchKeyEffect(rows, 2, "ArrowLeft")).toEqual({ type: "toggle", index: 2 });
    expect(searchKeyEffect(rows, 4, "ArrowLeft")).toEqual({ type: "focus", index: 3 });
    expect(searchKeyEffect(rows, 4, "Enter")).toEqual({ type: "activate", index: 4 });
    expect(searchKeyEffect(rows, 3, "Enter")).toEqual({ type: "activate", index: 3 });
    expect(searchKeyEffect(rows, 2, "Enter")).toEqual({ type: "toggle", index: 2 });
  });
});

describe("searchMenuItems", () => {
  const ids = (row: SearchRow) => searchMenuItems(row).flatMap((entry) => (entry.type === "item" ? [entry.id] : []));
  const rows = flattenSearchTree(buildSearchTree([file("src/a.ts", [3])]), new Set());

  it("폴더·파일은 Finder·경로 복사, 일치 줄은 경로:줄 복사까지", () => {
    const [dir, fileRow, match] = rows;
    expect(dir?.kind).toBe("dir");
    expect(dir && ids(dir)).toEqual(["reveal", "copyPath", "copyRelativePath"]);
    expect(fileRow && ids(fileRow)).toEqual(["reveal", "copyPath", "copyRelativePath"]);
    expect(match && ids(match)).toEqual(["reveal", "copyPath", "copyRelativePath", "copyLocation"]);
  });

  it("폴더 행에도 경로가 있고, 일치 줄 위치는 경로:줄", () => {
    const [dir, , match] = rows;
    expect(dir?.kind === "dir" && dir.path).toBe("src");
    expect(match && locationOf(match)).toBe("src/a.ts:3");
  });
});

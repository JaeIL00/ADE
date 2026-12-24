import { describe, expect, it } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { clickModeOf, rangeSelection, targetsOf, toggledSelection } from "./multi-select.mts";
import type { TreeRowModel } from "./tree-model.mts";

const p = (path: string): ProjectPath => path as ProjectPath;
const row = (path: string, extra: Partial<TreeRowModel> = {}): TreeRowModel => ({
  path: p(path),
  name: path,
  type: "file",
  depth: 0,
  expanded: false,
  loading: false,
  ignored: false,
  badge: null,
  descendantBadge: null,
  ...extra,
});

describe("다중 선택 (목업 03-02·03-06b)", () => {
  it("⇧ 범위 · ⌘ 더하기 · 그냥 클릭", () => {
    expect(clickModeOf({ metaKey: false, shiftKey: true })).toBe("range");
    expect(clickModeOf({ metaKey: true, shiftKey: false })).toBe("toggle");
    expect(clickModeOf({ metaKey: false, shiftKey: false })).toBe("single");
  });

  it("⌘클릭은 더하고 빼되 마지막 하나는 남김", () => {
    expect(toggledSelection([p("a")], p("b"))).toEqual(["a", "b"]);
    expect(toggledSelection([p("a"), p("b")], p("a"))).toEqual(["b"]);
    expect(toggledSelection([p("a")], p("a"))).toEqual(["a"]);
  });

  it("⇧클릭은 기준부터 누른 행까지 (위로도), 안내 행 제외, 기준이 없으면 누른 행만", () => {
    const rows = [row("a"), row("b"), row("b/empty", { note: { kind: "empty" } }), row("c"), row("d")];
    expect(rangeSelection(rows, p("b"), p("d"))).toEqual(["b", "c", "d"]);
    expect(rangeSelection(rows, p("d"), p("a"))).toEqual(["a", "b", "c", "d"]);
    expect(rangeSelection(rows, p("gone"), p("c"))).toEqual(["c"]);
  });

  it("여럿 고른 행 중 하나에서 부르면 모두, 밖이면 그 행만", () => {
    expect(targetsOf([p("a"), p("b")], p("b"))).toEqual(["a", "b"]);
    expect(targetsOf([p("a"), p("b")], p("c"))).toEqual(["c"]);
    expect(targetsOf([p("a")], p("a"))).toEqual(["a"]);
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { hasOpenChildren, useExplorerStore } from "./explorer.mts";

const p = (path: string): ProjectPath => path as ProjectPath;
const state = () => useExplorerStore.getState();
const expanded = (): readonly string[] => [...state().expanded].sort();

describe("useExplorerStore", () => {
  beforeEach(() => state().reset());

  it("드러내기는 이미 고른 것 중 하나면 여럿 고른 채, 아니면 그 파일 하나로", () => {
    state().select(p("a.ts"));
    state().setSelection([p("a.ts"), p("b.ts")]);
    state().reveal(p("a.ts"));
    expect(state().selection).toEqual(["a.ts", "b.ts"]);
    state().reveal(p("src/c.ts"));
    expect(state().selection).toEqual(["src/c.ts"]);
  });

  it("하위 모두 접기: 그 폴더 안 펼친 폴더만 접고 폴더 자신·이름이 겹치는 옆 폴더는 그대로 (목업 03-06b)", () => {
    state().expandMany([p("src"), p("src/api"), p("src/api/v1"), p("srcs"), p("docs")]);
    expect(hasOpenChildren(state().expanded, p("src"))).toBe(true);
    state().collapseChildren(p("src"));
    expect(expanded()).toEqual(["docs", "src", "srcs"]);
    expect(hasOpenChildren(state().expanded, p("src"))).toBe(false);
  });

  it("toggle은 펼침·접힘을 번갈아 바꿈", () => {
    state().toggle(p("src"));
    expect(expanded()).toEqual(["src"]);
    state().toggle(p("src"));
    expect(expanded()).toEqual([]);
  });

  it("setExpanded가 이미 같은 상태면 참조를 유지 (다시 그리지 않음)", () => {
    state().setExpanded(p("src"), true);
    const before = state().expanded;
    state().setExpanded(p("src"), true);
    expect(state().expanded).toBe(before);
    state().setExpanded(p("src"), false);
    expect(expanded()).toEqual([]);
  });

  it("reveal은 조상 폴더를 펼치고 파일을 선택", () => {
    state().setExpanded(p("src"), true);
    state().reveal(p("src/api/deep/a.ts"));
    expect(expanded()).toEqual(["src", "src/api", "src/api/deep"]);
    expect(state().selected).toBe("src/api/deep/a.ts");
  });

  it("reveal할 폴더가 이미 모두 펼쳐져 있으면 펼침 참조 유지", () => {
    state().setExpanded(p("src"), true);
    const before = state().expanded;
    state().reveal(p("src/a.ts"));
    expect(state().expanded).toBe(before);
  });

  it("이름을 바꾸면 하위 폴더 펼침과 선택 경로도 따라감", () => {
    state().setExpanded(p("src"), true);
    state().setExpanded(p("src/lib"), true);
    state().setExpanded(p("srcx"), true);
    state().select(p("src/lib/a.ts"));
    state().moved(p("src"), p("app"));
    expect(expanded()).toEqual(["app", "app/lib", "srcx"]);
    expect(state().selected).toBe("app/lib/a.ts");
  });

  it("삭제(to=null)하면 그 안의 펼침·선택을 없앰", () => {
    state().setExpanded(p("src"), true);
    state().setExpanded(p("src/lib"), true);
    state().setExpanded(p("docs"), true);
    state().select(p("src/lib/a.ts"));
    state().moved(p("src"), null);
    expect(expanded()).toEqual(["docs"]);
    expect(state().selected).toBeNull();
  });

  it("관계없는 선택은 그대로", () => {
    state().select(p("docs/a.md"));
    state().moved(p("src"), p("app"));
    expect(state().selected).toBe("docs/a.md");
  });

  it("reset은 펼침·선택·편집을 비움", () => {
    state().setExpanded(p("src"), true);
    state().select(p("src"));
    state().setEdit({ kind: "rename", path: p("src") });
    state().reset();
    expect(expanded()).toEqual([]);
    expect(state().selected).toBeNull();
    expect(state().edit).toBeNull();
  });
});

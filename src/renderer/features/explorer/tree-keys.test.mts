import { describe, expect, it } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { isTypeAheadKey, treeKeyEffect, typeAheadIndex } from "./tree-keys.mts";
import type { TreeRowModel } from "./tree-model.mts";

const row = (path: string, depth: number, type: "dir" | "file", expanded = false): TreeRowModel => ({
  path: path as ProjectPath,
  name: path,
  type,
  depth,
  expanded,
  loading: false,
  ignored: false,
  badge: null,
  descendantBadge: null,
});

// src(펼침) > api(접힘), App.tsx / package.json
const rows = [
  row("src", 0, "dir", true),
  row("src/api", 1, "dir"),
  row("src/App.tsx", 1, "file"),
  row("package.json", 0, "file"),
];

describe("treeKeyEffect", () => {
  it.each([
    [0, "ArrowDown", { type: "focus", index: 1 }],
    [3, "ArrowDown", { type: "focus", index: 3 }],
    [0, "ArrowUp", { type: "focus", index: 0 }],
    [0, "ArrowRight", { type: "focus", index: 1 }],
    [1, "ArrowRight", { type: "toggle", index: 1 }],
    [2, "ArrowRight", { type: "none" }],
    [0, "ArrowLeft", { type: "toggle", index: 0 }],
    [2, "ArrowLeft", { type: "focus", index: 0 }],
    [3, "ArrowLeft", { type: "none" }],
    [1, "Enter", { type: "toggle", index: 1 }],
    [2, "Enter", { type: "activate", index: 2 }],
    [2, "Home", { type: "focus", index: 0 }],
    [0, "End", { type: "focus", index: 3 }],
    [0, "x", { type: "none" }],
  ] as const)("행 %d에서 %s → %j", (index, key, effect) => expect(treeKeyEffect(rows, index, key)).toEqual(effect));
});

describe("앞글자 이동 (목업 03-02, WAI-ARIA type-ahead)", () => {
  const named = (name: string, extra: Partial<TreeRowModel> = {}): TreeRowModel => ({
    ...row(name, 0, "file"),
    ...extra,
  });
  // README.md · scripts · src · Server.ts · 안내 행 · setup.sh
  const list = [
    named("README.md"),
    named("scripts"),
    named("src"),
    named("Server.ts"),
    named("s-note", { note: { kind: "empty" } } as Partial<TreeRowModel>),
    named("setup.sh"),
  ];

  it("한 글자는 다음 행부터, 같은 글자를 거듭 치면 차례로 돌고 끝에서 처음으로", () => {
    expect(typeAheadIndex(list, 0, "s")).toBe(1);
    expect(typeAheadIndex(list, 1, "ss")).toBe(2);
    // 대소문자 무시, 안내 행 건너뜀
    expect(typeAheadIndex(list, 3, "sss")).toBe(5);
    expect(typeAheadIndex(list, 5, "ssss")).toBe(1);
  });

  it("여러 글자는 지금 행부터 다듬어 찾고, 없으면 null", () => {
    expect(typeAheadIndex(list, 1, "sr")).toBe(2);
    expect(typeAheadIndex(list, 2, "se")).toBe(3);
    expect(typeAheadIndex(list, 0, "zz")).toBeNull();
  });

  it("수정 키 없는 글자 하나만 (공백·조합 중·단축키 제외)", () => {
    const key = (value: string, mods: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean }> = {}) => ({
      key: value,
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      ...mods,
    });
    expect(isTypeAheadKey(key("s"))).toBe(true);
    expect(isTypeAheadKey(key(" "))).toBe(false);
    expect(isTypeAheadKey(key("Process"))).toBe(false);
    expect(isTypeAheadKey(key("s", { metaKey: true }))).toBe(false);
  });
});

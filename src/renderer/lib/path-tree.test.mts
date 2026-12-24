import { describe, expect, it } from "vitest";
import { type PathTreeNode, buildPathTree, leavesOf } from "./path-tree.mts";

// 노드를 "이름" 또는 "이름/[자식…]" 문자열로
const shape = (nodes: readonly PathTreeNode<string>[]): readonly unknown[] =>
  nodes.map((node) => (node.kind === "leaf" ? node.name : { [node.name]: shape(node.children) }));

describe("buildPathTree", () => {
  it("폴더 먼저·이름 순, 한 자식 폴더 사슬은 합침", () => {
    const tree = buildPathTree(["src/main/a.ts", "src/main/b.ts", "README.md", "docs/x/y/z.md"], (path) => path);
    expect(shape(tree)).toEqual([{ "docs/x/y": ["z.md"] }, { "src/main": ["a.ts", "b.ts"] }, "README.md"]);
  });

  it("합친 폴더의 path는 마지막 폴더 경로", () => {
    const [dir] = buildPathTree(["a/b/c.ts"], (path) => path);
    expect(dir?.kind === "dir" && [dir.name, dir.path]).toEqual(["a/b", "a/b"]);
  });

  it("leavesOf: 폴더 아래 모든 값", () => {
    const [dir] = buildPathTree(["s/a.ts", "s/t/b.ts", "s/t/c.ts"], (path) => path);
    expect(dir && leavesOf(dir)).toEqual(["s/t/b.ts", "s/t/c.ts", "s/a.ts"]);
  });
});

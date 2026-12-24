import type { ProjectPath } from "#shared/domain/brand.mts";
import type { CodeSearchFile, CodeSearchLine } from "#shared/domain/code-search.mts";
import type { ContextMenuItem } from "#shared/ipc/main.contract.mts";
import { type PathTreeNode, buildPathTree } from "../../lib/path-tree.mts";

// 결과 트리 노드: 폴더(한 자식 폴더 사슬은 "a/b"로 합침)와 파일
export type SearchTreeNode =
  | {
      readonly kind: "dir";
      readonly path: string;
      readonly name: string;
      readonly count: number;
      readonly children: readonly SearchTreeNode[];
    }
  | { readonly kind: "file"; readonly path: ProjectPath; readonly name: string; readonly file: CodeSearchFile };

// 화면 행 (가상 스크롤용 평탄화 결과). key는 접기 상태 키 겸 React key
export type SearchRow =
  | {
      readonly kind: "dir";
      readonly key: string;
      readonly path: ProjectPath;
      readonly name: string;
      readonly depth: number;
      readonly count: number;
      readonly expanded: boolean;
    }
  | {
      readonly kind: "file";
      readonly key: string;
      readonly path: ProjectPath;
      readonly name: string;
      readonly depth: number;
      readonly count: number;
      readonly expanded: boolean;
      // 파일을 열 때 이동할 첫 일치
      readonly first: CodeSearchLine | null;
    }
  | {
      readonly kind: "match";
      readonly key: string;
      readonly path: ProjectPath;
      readonly depth: number;
      readonly match: CodeSearchLine;
    };

const countOf = (node: SearchTreeNode): number => (node.kind === "dir" ? node.count : node.file.count);

// 공용 경로 트리 → 검색 트리 (폴더 개수는 하위 일치 수 합)
const toSearchNode = (node: PathTreeNode<CodeSearchFile>): SearchTreeNode =>
  node.kind === "leaf"
    ? { kind: "file", path: node.value.path, name: node.name, file: node.value }
    : dirNode(node.path, node.name, node.children.map(toSearchNode));

const dirNode = (path: string, name: string, children: readonly SearchTreeNode[]): SearchTreeNode => ({
  kind: "dir",
  path,
  name,
  count: children.reduce((sum, child) => sum + countOf(child), 0),
  children,
});

/**
 * 파일별 결과 → 폴더 트리
 * @returns 루트 수준 노드 (폴더 먼저, 이름 순)
 */
export const buildSearchTree = (files: readonly CodeSearchFile[]): readonly SearchTreeNode[] =>
  buildPathTree(files, (file) => file.path).map(toSearchNode);

/**
 * 트리 → 화면 행 (접힌 폴더·파일의 자식은 뺌)
 * @param collapsed - 접은 노드 key (기본은 모두 펼침)
 */
export const flattenSearchTree = (
  nodes: readonly SearchTreeNode[],
  collapsed: ReadonlySet<string>,
  depth = 0,
): readonly SearchRow[] =>
  nodes.flatMap((node): readonly SearchRow[] => {
    const key = node.kind === "dir" ? `d:${node.path}` : `f:${node.path}`;
    const expanded = !collapsed.has(key);
    return node.kind === "dir"
      ? [
          { kind: "dir", key, path: node.path as ProjectPath, name: node.name, depth, count: node.count, expanded },
          ...(expanded ? flattenSearchTree(node.children, collapsed, depth + 1) : []),
        ]
      : [
          {
            kind: "file",
            key,
            path: node.path,
            name: node.name,
            depth,
            count: node.file.count,
            expanded,
            first: node.file.lines[0] ?? null,
          },
          ...(expanded
            ? node.file.lines.map((match): SearchRow => ({
                kind: "match",
                key: `m:${node.path}:${match.line}`,
                path: node.path,
                depth: depth + 1,
                match,
              }))
            : []),
        ];
  });

// 모든 폴더·파일 key (모두 접기)
export const allNodeKeys = (nodes: readonly SearchTreeNode[]): readonly string[] =>
  nodes.flatMap((node) =>
    node.kind === "dir" ? [`d:${node.path}`, ...allNodeKeys(node.children)] : [`f:${node.path}`],
  );

export type SearchKeyEffect =
  | { readonly type: "focus"; readonly index: number }
  | { readonly type: "toggle"; readonly index: number }
  | { readonly type: "activate"; readonly index: number }
  | { readonly type: "none" };

/**
 * 결과 트리 키보드 (WAI-ARIA tree 패턴)
 * ↑↓ 이동 · → 펼치기/첫 자식 · ← 접기/부모 · Enter 폴더 토글, 파일·일치 줄 열기 · Home/End
 */
export const searchKeyEffect = (rows: readonly SearchRow[], index: number, key: string): SearchKeyEffect => {
  const row = rows[index];
  const last = rows.length - 1;
  const branch = row !== undefined && row.kind !== "match";
  const parent = rows.slice(0, index).findLastIndex((candidate) => candidate.depth === (row?.depth ?? 0) - 1);
  switch (key) {
    case "ArrowDown":
      return { type: "focus", index: Math.min(index + 1, last) };
    case "ArrowUp":
      return { type: "focus", index: Math.max(index - 1, 0) };
    case "Home":
      return { type: "focus", index: 0 };
    case "End":
      return { type: "focus", index: last };
    case "ArrowRight":
      return !branch
        ? { type: "none" }
        : row.expanded
          ? { type: "focus", index: Math.min(index + 1, last) }
          : { type: "toggle", index };
    case "ArrowLeft":
      return branch && row.expanded
        ? { type: "toggle", index }
        : parent >= 0
          ? { type: "focus", index: parent }
          : { type: "none" };
    case "Enter":
      return row ? { type: row.kind === "dir" ? "toggle" : "activate", index } : { type: "none" };
    default:
      return { type: "none" };
  }
};

// 결과 행 우클릭 동작
export type SearchCommand = "reveal" | "copyPath" | "copyRelativePath" | "copyLocation";

const item = (id: SearchCommand, label: string): ContextMenuItem => ({ type: "item", id, label });

/**
 * 결과 행 우클릭 메뉴 (D3 네이티브): 일치 줄이면 경로:줄 복사 추가
 */
export const searchMenuItems = (row: SearchRow): readonly ContextMenuItem[] => [
  item("reveal", "Finder에서 보기"),
  { type: "separator" },
  item("copyPath", "경로 복사"),
  item("copyRelativePath", "상대 경로 복사"),
  ...(row.kind === "match" ? [item("copyLocation", "경로:줄 복사")] : []),
];

// 경로:줄 (일치 줄이 아니면 경로만)
export const locationOf = (row: SearchRow): string =>
  row.kind === "match" ? `${row.path}:${row.match.line}` : row.path;

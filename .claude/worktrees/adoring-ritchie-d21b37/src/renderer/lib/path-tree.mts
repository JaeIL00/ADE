// 경로 트리 노드: 폴더(한 자식 폴더 사슬은 "a/b"로 합침)와 잎
export type PathTreeNode<T> =
  | {
      readonly kind: "dir";
      readonly path: string;
      readonly name: string;
      readonly children: readonly PathTreeNode<T>[];
    }
  | { readonly kind: "leaf"; readonly path: string; readonly name: string; readonly value: T };

type Pending<T> = { readonly segments: readonly string[]; readonly path: string; readonly value: T };

// 폴더 먼저, 같은 종류끼리는 이름 순
const compareNodes = <T,>(a: PathTreeNode<T>, b: PathTreeNode<T>): number =>
  a.kind !== b.kind ? (a.kind === "dir" ? -1 : 1) : a.name.localeCompare(b.name);

// 자식이 폴더 하나뿐이면 이름을 합침 (VS Code의 compact folders)
const compact = <T,>(node: PathTreeNode<T>): PathTreeNode<T> => {
  const only = node.kind === "dir" && node.children.length === 1 ? node.children[0] : undefined;
  return node.kind === "dir" && only?.kind === "dir" ? compact({ ...only, name: `${node.name}/${only.name}` }) : node;
};

// 첫 경로 조각별로 묶어 재귀적으로 트리 구성
const buildLevel = <T,>(items: readonly Pending<T>[], prefix: string): readonly PathTreeNode<T>[] => {
  const leaves = items
    .filter((item) => item.segments.length === 1)
    .map((item): PathTreeNode<T> => ({
      kind: "leaf",
      path: item.path,
      name: item.segments[0] ?? "",
      value: item.value,
    }));
  const groups = Map.groupBy(
    items.filter((item) => item.segments.length > 1),
    (item) => item.segments[0] ?? "",
  );
  const dirs = [...groups].map(([name, members]): PathTreeNode<T> => {
    const path = prefix ? `${prefix}/${name}` : name;
    return compact({
      kind: "dir",
      path,
      name,
      children: buildLevel(
        members.map((member) => ({ ...member, segments: member.segments.slice(1) })),
        path,
      ),
    });
  });
  return [...dirs, ...leaves].sort(compareNodes);
};

/**
 * 경로 목록 → 폴더 트리 (탐색기·검색·Git 공용)
 * @param pathOf - 항목의 "/" 구분 상대 경로
 * @returns 루트 수준 노드 (폴더 먼저, 이름 순)
 */
export const buildPathTree = <T,>(items: readonly T[], pathOf: (item: T) => string): readonly PathTreeNode<T>[] =>
  buildLevel(
    items.map((value) => ({ segments: pathOf(value).split("/"), path: pathOf(value), value })),
    "",
  );

// 노드 아래 모든 잎 값 (폴더 단위 일괄 동작)
export const leavesOf = <T,>(node: PathTreeNode<T>): readonly T[] =>
  node.kind === "leaf" ? [node.value] : node.children.flatMap(leavesOf);

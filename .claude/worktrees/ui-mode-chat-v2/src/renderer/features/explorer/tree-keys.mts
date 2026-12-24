import type { TreeRowModel } from "./tree-model.mts";

export type TreeKeyEffect =
  | { readonly type: "focus"; readonly index: number }
  | { readonly type: "toggle"; readonly index: number }
  | { readonly type: "activate"; readonly index: number }
  | { readonly type: "none" };

// 부모 폴더 행 위치 (자신보다 위에서 depth가 하나 작은 첫 행)
const parentIndex = (rows: readonly TreeRowModel[], index: number): number => {
  const depth = rows[index]?.depth ?? 0;
  const found = rows.slice(0, index).findLastIndex((row) => row.depth === depth - 1);
  return found;
};

/**
 * 트리 키보드 (WAI-ARIA tree 패턴)
 * ↑↓ 이동 · → 펼치기/첫 자식 · ← 접기/부모 · Enter 열기 · Home/End
 */
export const treeKeyEffect = (rows: readonly TreeRowModel[], index: number, key: string): TreeKeyEffect => {
  const row = rows[index];
  const last = rows.length - 1;
  const isDir = row?.type === "dir";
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
      return !isDir
        ? { type: "none" }
        : row.expanded
          ? { type: "focus", index: Math.min(index + 1, last) }
          : { type: "toggle", index };
    case "ArrowLeft": {
      const parent = parentIndex(rows, index);
      return isDir && row.expanded
        ? { type: "toggle", index }
        : parent >= 0
          ? { type: "focus", index: parent }
          : { type: "none" };
    }
    case "Enter":
      return row ? { type: isDir ? "toggle" : "activate", index } : { type: "none" };
    default:
      return { type: "none" };
  }
};

// 앞글자 입력을 이어 붙이는 시간 (macOS 목록과 비슷한 길이 — 이보다 쉬면 새로 찾음)
export const TYPE_AHEAD_RESET_MS = 800;

/**
 * 앞글자 이동 키 (목업 03-02 "글자 입력 = 이름 앞글자 점프"): 수정 키 없는 글자 하나 (공백·IME 조합 제외)
 */
export const isTypeAheadKey = (event: {
  readonly key: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
}): boolean => event.key.length === 1 && event.key !== " " && !event.metaKey && !event.ctrlKey && !event.altKey;

/**
 * 앞글자 이동 (WAI-ARIA tree "type-ahead", Finder·VS Code): 이름이 입력으로 시작하는 다음 행
 * 같은 글자를 거듭 치면 그 글자로 시작하는 행을 차례로 돎, 여러 글자면 지금 행부터 다듬어 찾음. 대소문자 무시, 끝에서 처음으로
 * @param rows - 보이는 행 · index - 지금 행 · query - 이어 친 글자
 * @returns 옮길 행 위치, 없으면 null
 */
export const typeAheadIndex = (rows: readonly TreeRowModel[], index: number, query: string): number | null => {
  const lower = query.toLowerCase();
  const cycling = [...lower].every((char) => char === lower[0]);
  const needle = cycling ? (lower[0] ?? "") : lower;
  // 한 글자·같은 글자 반복은 다음 행부터 (지금 행에 머물지 않게), 여러 글자는 지금 행부터
  const start = cycling ? index + 1 : index;
  const order = rows.map((_, offset) => (start + offset) % Math.max(rows.length, 1));
  const found = order.find((at) => {
    const row = rows[at];
    return row !== undefined && !row.draft && row.note === undefined && row.name.toLowerCase().startsWith(needle);
  });
  return needle === "" || found === undefined ? null : found;
};

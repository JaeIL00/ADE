// 탐색기 행을 끌 때 싣는 프로젝트 경로 형식 (트리 안 이동 · 대화에 첨부 공용)
export const TREE_DRAG_TYPE = "application/x-ade-path";
// 끄는 행이 폴더일 때 함께 싣는 표시 (끄는 동안엔 내용을 읽을 수 없어 형식으로 알림 — 에디터는 폴더를 받지 않음)
export const TREE_DIR_DRAG_TYPE = "application/x-ade-dir";

// 끄는 행 모두 (다중 선택 끌기, NB): [{ path, dir }] JSON — 첫 경로는 TREE_DRAG_TYPE에도 실음
export const TREE_ITEMS_DRAG_TYPE = "application/x-ade-items";

export type DraggedItem = { readonly path: string; readonly dir: boolean };

const isDraggedItem = (value: unknown): value is DraggedItem =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { path?: unknown }).path === "string" &&
  typeof (value as { dir?: unknown }).dir === "boolean";

// 깨진 JSON이면 null (다른 앱이 같은 형식 이름을 쓸 수도 있음)
const parseJson = (raw: string): unknown => {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
};

/**
 * 놓인 탐색기 항목: 여럿을 실었으면 그 목록, 아니면 한 경로 (폴더 표시로 dir)
 * @param data - DataTransfer (getData·types)
 */
export const draggedItemsOf = (data: {
  readonly types: readonly string[];
  readonly getData: (type: string) => string;
}): readonly DraggedItem[] => {
  const parsed = data.types.includes(TREE_ITEMS_DRAG_TYPE) ? parseJson(data.getData(TREE_ITEMS_DRAG_TYPE)) : null;
  const single = data.getData(TREE_DRAG_TYPE);
  return Array.isArray(parsed) && parsed.every(isDraggedItem)
    ? parsed
    : single
      ? [{ path: single, dir: data.types.includes(TREE_DIR_DRAG_TYPE) }]
      : [];
};

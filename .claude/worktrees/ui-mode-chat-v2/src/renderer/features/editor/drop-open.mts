import { TREE_DIR_DRAG_TYPE, TREE_DRAG_TYPE } from "../explorer/drag-type.mts";

/**
 * 에디터에 놓아 열 수 있는 드래그 (목업 04-13): OS 파일 또는 탐색기의 파일 행 — 폴더 행·글 끌기는 아님
 * @param types - DataTransfer.types
 */
export const acceptsOpenDrop = (types: readonly string[]): boolean =>
  types.includes("Files") || (types.includes(TREE_DRAG_TYPE) && !types.includes(TREE_DIR_DRAG_TYPE));

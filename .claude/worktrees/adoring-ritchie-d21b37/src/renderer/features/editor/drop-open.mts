import type { ProjectPath } from "#shared/domain/brand.mts";
import { TREE_DIR_DRAG_TYPE, TREE_DRAG_TYPE } from "../explorer/drag-type.mts";

/**
 * 에디터에 놓아 열 수 있는 드래그 (목업 04-13): OS 파일 또는 탐색기의 파일 행 — 폴더 행·글 끌기는 아님
 * @param types - DataTransfer.types
 */
export const acceptsOpenDrop = (types: readonly string[]): boolean =>
  types.includes("Files") || (types.includes(TREE_DRAG_TYPE) && !types.includes(TREE_DIR_DRAG_TYPE));

/**
 * Finder에서 끈 파일의 프로젝트 기준 경로 (프로젝트 밖이면 null)
 * @param root - 프로젝트 루트 절대 경로
 * @param absolute - 끈 파일 절대 경로
 */
export const projectPathOfDrop = (root: string, absolute: string): ProjectPath | null => {
  const base = root.endsWith("/") ? root : `${root}/`;
  return absolute.startsWith(base) && absolute.length > base.length
    ? (absolute.slice(base.length) as ProjectPath)
    : null;
};

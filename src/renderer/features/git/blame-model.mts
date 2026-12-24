import type { ProjectPath } from "#shared/domain/brand.mts";
import type { EditorState } from "../../stores/editor.mts";

export const UNCOMMITTED_LABEL = "커밋 전";

/**
 * 작성자를 조회할 파일: 활성 파일 탭 (저장 전 변경이 있으면 줄이 밀려 어긋나므로 제외)
 */
export const blameTargetOf = (state: EditorState): ProjectPath | null => {
  const tab = state.tabs.find((item) => item.key === state.active);
  return tab && !tab.diff && tab.kind === "text" && !tab.dirty ? tab.path : null;
};

/**
 * 커서 줄의 표시 문구
 * @param authors - 줄 순서대로 작성자 (커밋 전 줄은 null)
 * @param line - 커서 줄 (1부터)
 * @returns 작성자 이름, 커밋 전이면 안내 문구, 해당 줄이 없으면 null
 */
export const blameLabel = (authors: readonly (string | null)[], line: number | null): string | null =>
  line === null || line < 1 || line > authors.length ? null : (authors[line - 1] ?? UNCOMMITTED_LABEL);

import { createScoped } from "./scope.mts";
import type { ProjectPath } from "#shared/domain/brand.mts";

// 편집기 보이는 영역 (마크다운 분할 보기에서 미리보기가 따라감)
export type EditorViewport = {
  readonly path: ProjectPath;
  // 맨 위 줄 (소수: 줄 안에서 얼마나 내려갔는지)
  readonly topLine: number;
  readonly lineCount: number;
};

type EditorViewportState = {
  readonly viewport: EditorViewport | null;
  readonly update: (viewport: EditorViewport) => void;
};

// 스크롤마다 바뀌므로 에디터 스토어와 분리 (구독자만 다시 계산)
export const useEditorViewportStore = createScoped<EditorViewportState>((set) => ({
  viewport: null,
  update: (viewport) => set({ viewport }),
}));

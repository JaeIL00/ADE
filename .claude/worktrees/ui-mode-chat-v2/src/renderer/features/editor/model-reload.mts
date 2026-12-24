import type * as MonacoApi from "monaco-editor/editor/editor.api";
import type { EditorTab } from "../../stores/editor.mts";

// 모델마다 마지막으로 맞춘 다시 불러오기 차례 (탭이 뒤에 있으면 편집기가 없어 못 받은 것을 앞으로 올 때 맞춤)
export const appliedReload = new WeakMap<MonacoApi.editor.ITextModel, number>();

// 경로를 옮겨 새로 만든 모델에 옛 모델의 차례를 이어 줌: 없으면 처음 붙은 모델로 보여 저장 안 한 변경을 디스크 내용으로 덮음
export const carryAppliedReload = (from: MonacoApi.editor.ITextModel, to: MonacoApi.editor.ITextModel): void => {
  const applied = appliedReload.get(from);
  applied !== undefined && appliedReload.set(to, applied);
};

/**
 * 모델에 넣을 디스크 내용 (외부 변경·충돌 해결의 다시 불러오기)
 * 뒤에 있던 탭은 편집기가 안 그려져 다시 불러오기를 못 받음 → 앞으로 올 때 차례(reloadToken)가 밀린 모델만 맞춤
 * 차례가 같으면 그대로: 저장하는 동안 친 글은 savedText와 달라도 지우지 않음
 * @param applied - 이 모델에 마지막으로 맞춘 차례 (처음 붙은 모델이면 undefined)
 * @returns 넣을 본문, 바꿀 것이 없으면 null
 */
export const reloadTextFor = (
  modelText: string,
  applied: number | undefined,
  tab: Pick<EditorTab, "reloadToken" | "savedText">,
): string | null => (applied !== tab.reloadToken && modelText !== tab.savedText ? tab.savedText : null);

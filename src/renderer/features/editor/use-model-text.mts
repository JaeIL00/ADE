import { useScope } from "../../stores/scope.mts";
import { useEffect, useState } from "react";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type * as MonacoApi from "monaco-editor/editor/editor.api";
import { loadMonaco, modelPathOf } from "./monaco-loader.mts";

export type MonacoModel = MonacoApi.editor.ITextModel;
type MonacoDisposable = MonacoApi.IDisposable;

// 입력 중 다시 그리기 간격 (목업 04: 디바운스 150ms)
const RENDER_DELAY_MS = 150;

/**
 * 열린 모델의 지금 본문 (저장 안 한 편집 포함): 마크다운·SVG 미리보기가 입력을 따라 다시 그림
 * @param fallback - 모델이 아직 없을 때 쓸 디스크 내용
 * @param modelRef - 구독 중인 모델을 담을 곳 (미리보기에서 바로 고칠 때)
 */
export const useModelText = (
  path: ProjectPath,
  fallback: string,
  modelRef?: React.RefObject<MonacoModel | null>,
): string => {
  const [text, setText] = useState(fallback);
  const workspaceId = useScope().id;
  useEffect(() => {
    const state: { dispose: (() => void) | null; timer: ReturnType<typeof setTimeout> | undefined; live: boolean } = {
      dispose: null,
      timer: undefined,
      live: true,
    };
    void loadMonaco().then(({ monaco }) => {
      const uri = monaco.Uri.parse(modelPathOf(path, workspaceId));
      // 모델 구독: 지금 본문으로 맞추고 편집을 따라감
      const follow = (model: MonacoModel): MonacoDisposable => {
        modelRef && (modelRef.current = model);
        state.live && setText(model.getValue());
        return model.onDidChangeContent(() => {
          clearTimeout(state.timer);
          state.timer = setTimeout(() => setText(model.getValue()), RENDER_DELAY_MS);
        });
      };
      const existing = monaco.editor.getModel(uri);
      const subscriptions: MonacoDisposable[] = [];
      existing && state.live && subscriptions.push(follow(existing));
      // 미리보기로 먼저 열면(SVG 기본) 편집기가 모델을 만들기 전이라 생길 때 구독 — 없으면 고친 내용이 그림에 안 나옴
      const created =
        !existing && state.live
          ? monaco.editor.onDidCreateModel((model) => {
              model.uri.toString() === uri.toString() && subscriptions.push(follow(model));
            })
          : null;
      state.dispose = () => {
        created?.dispose();
        subscriptions.forEach((subscription) => subscription.dispose());
      };
    });
    return () => {
      modelRef && (modelRef.current = null);
      state.live = false;
      clearTimeout(state.timer);
      state.dispose?.();
    };
  }, [path, workspaceId, modelRef]);
  return text;
};

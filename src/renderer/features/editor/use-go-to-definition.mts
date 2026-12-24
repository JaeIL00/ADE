import { useEffect, useRef } from "react";
import type * as MonacoApi from "monaco-editor/editor/editor.api";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { Definition } from "#shared/domain/diagnostics.mts";
import type { FileContent } from "#shared/domain/fs.mts";
import { useEditorStore } from "../../stores/editor.mts";
import { useOpenBridge } from "../../stores/open-bridge.mts";
import { useScope } from "../../stores/scope.mts";
import { languageOf } from "../../theme/shiki-theme.mts";
import { type Monaco, modelPathOf } from "./monaco-loader.mts";
import type { MountedEditor } from "./use-gutter.mts";

// 정의 찾기(TS 서버)·대상 파일 읽기 (작업 공간)
export type DefinitionSource = {
  readonly find: (path: ProjectPath, line: number, column: number) => Promise<readonly Definition[]>;
  readonly read: (path: ProjectPath) => Promise<FileContent | null>;
};

// TS 서버가 다루는 언어
const TS_LANGUAGES = ["typescript", "tsx", "javascript", "jsx"];

// Monaco가 넘기는 선택 범위·위치 → 이동할 줄·열 (없으면 첫 줄)
export const lineColumnOf = (
  target: MonacoApi.IRange | MonacoApi.IPosition | undefined,
): { readonly line: number; readonly column: number } =>
  target === undefined
    ? { line: 1, column: 1 }
    : "startLineNumber" in target
      ? { line: target.startLineNumber, column: target.startColumn }
      : { line: target.lineNumber, column: target.column };

/**
 * ⌘클릭·F12 정의로 이동: 같은 파일이면 그 줄로 스크롤, 다른 파일이면 탭을 열어 그 줄로 (문제 위치 이동과 같은 길)
 * 정의 제공자·여는 처리기는 Monaco 전역이라 이 편집기의 모델·편집기에만 답함
 */
export const useGoToDefinition = (
  mounted: MountedEditor | null,
  path: ProjectPath,
  source: DefinitionSource | undefined,
): void => {
  const workspaceId = useScope().id;
  const openApi = useOpenBridge.useApi();
  const editorApi = useEditorStore.useApi();
  // 최신 source (제공자는 마운트·경로마다 한 번 등록)
  const sourceRef = useRef(source);
  useEffect(() => {
    sourceRef.current = source;
  }, [source]);
  useEffect(() => {
    const editor = mounted?.editor;
    const monaco = mounted?.monaco;
    const live = { value: true };
    // 이 편집기가 알려 준 다른 파일 모델 URI → 경로 (여는 처리기가 탭으로 열 대상)
    const targets = new Map<string, ProjectPath>();
    // ⌘을 누르고 올렸을 때 밑줄·정의 미리보기는 대상 모델이 있어야 함 (없으면 Monaco가 "Model not found"로 거부)
    const previews = new Set<MonacoApi.editor.ITextModel>();
    const uriOf = async (api: Monaco, target: ProjectPath): Promise<MonacoApi.Uri> => {
      const uri = api.Uri.parse(modelPathOf(target, workspaceId));
      const content = api.editor.getModel(uri) ? null : await sourceRef.current?.read(target);
      // 읽는 동안 탭이 같은 모델을 만들었거나 편집기가 사라졌으면 만들지 않음
      const preview =
        live.value && content?.kind === "text" && !api.editor.getModel(uri)
          ? api.editor.createModel(content.text, languageOf(target), uri)
          : null;
      preview && previews.add(preview);
      targets.set(uri.toString(), target);
      return uri;
    };
    const provider =
      editor && monaco
        ? monaco.languages.registerDefinitionProvider(TS_LANGUAGES, {
            provideDefinition: async (model, position) => {
              const found =
                model === editor.getModel()
                  ? ((await sourceRef.current?.find(path, position.lineNumber, position.column)) ?? [])
                  : [];
              return Promise.all(
                found.map(async (target) => ({
                  uri: target.path === path ? model.uri : await uriOf(monaco, target.path),
                  range: new monaco.Range(target.line, target.column, target.line, target.column),
                })),
              );
            },
          })
        : undefined;
    // 다른 파일 정의: 탭으로 열기 (같은 파일은 Monaco가 스크롤)
    const opener = monaco?.editor.registerEditorOpener({
      openCodeEditor: (from, resource, selectionOrPosition) => {
        const target = from === editor ? targets.get(resource.toString()) : undefined;
        const { line, column } = lineColumnOf(selectionOrPosition);
        target && openApi.getState().openAt?.(target, line, column);
        return target !== undefined;
      },
    });
    return () => {
      live.value = false;
      provider?.dispose();
      opener?.dispose();
      // 미리보기로만 만든 모델 정리 (그 사이 탭으로 연 파일은 탭이 씀)
      const open = new Set(editorApi.getState().tabs.map((tab) => modelPathOf(tab.path, workspaceId)));
      previews.forEach((model) => {
        !model.isDisposed() && !open.has(model.uri.toString(true)) && model.dispose();
      });
    };
  }, [mounted, path, workspaceId, openApi, editorApi]);
};

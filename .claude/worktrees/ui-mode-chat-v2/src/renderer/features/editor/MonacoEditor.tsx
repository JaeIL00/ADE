import { DelayedLoading } from "../../components/ui/DelayedLoading.tsx";
import { useScope } from "../../stores/scope.mts";
import { toggleTabFocus, useTabFocusStore } from "../../stores/tab-focus.mts";
import Editor from "@monaco-editor/react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Kbd } from "../../components/ui/Kbd.tsx";
import { Icon } from "../../theme/icons.tsx";
import type * as MonacoApi from "monaco-editor/editor/editor.api";
import { useAppearanceStore } from "../../stores/appearance.mts";
import type { EditorTab } from "../../stores/editor.mts";
import { languageOf } from "../../theme/shiki-theme.mts";
import type { Hunk } from "#shared/domain/git.mts";
import { type MountedEditor, useGutter } from "./use-gutter.mts";
import { useMarkers } from "../diagnostics/use-markers.mts";
import { useCursorLine } from "./use-cursor-line.mts";
import { useSelectionToChat } from "./use-selection-to-chat.mts";
import { useReveal } from "./use-reveal.mts";
import { useViewportLine } from "./use-viewport-line.mts";
import { useEditorCommands } from "./use-editor-commands.mts";
import { isMarkdownPath } from "./MarkdownPreview.tsx";
import { useSearchHighlight } from "./use-search-highlight.mts";
import { type DefinitionSource, useGoToDefinition } from "./use-go-to-definition.mts";
import { applyEditorTheme, ensureLanguage, loadMonaco, modelPathOf } from "./monaco-loader.mts";
import { guardAppShortcuts } from "./app-shortcut-guard.mts";
import { appliedReload, reloadTextFor } from "./model-reload.mts";

type MonacoEditorProps = {
  readonly tab: EditorTab;
  readonly hunks: readonly Hunk[];
  readonly onDirtyChange: (dirty: boolean) => void;
  readonly onSave: (text: string) => void;
  // 저장 전 본문 변경 (TS 진단)
  readonly onTextChange?: (text: string) => void;
  // 거터 펼침의 "이 변경 stage"·"되돌리기" (GT-15)
  readonly onStageHunk?: (hunk: Hunk) => void;
  readonly onRevertHunk?: (hunk: Hunk) => void;
  // ⌘클릭 정의로 이동 (작업 공간 TS 서버)
  readonly definitions?: DefinitionSource;
};

// 에디터 옵션: 참조가 바뀌면 다시 그릴 때마다 updateOptions가 실행되므로 한 번만 만듦
const EDITOR_OPTIONS: MonacoApi.editor.IStandaloneEditorConstructionOptions = {
  fontFamily: "var(--font-mono)",
  fontSize: 13,
  lineHeight: 20,
  minimap: { enabled: false },
  scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
  scrollBeyondLastLine: false,
  renderLineHighlight: "line",
  automaticLayout: true,
  tabSize: 2,
  // 지금 블록 머리 고정: 언어 서비스가 없어 접기와 같은 들여쓰기 기준, 최대 3줄 (편집 공간을 많이 먹지 않게)
  stickyScroll: { enabled: true, maxLineCount: 3, defaultModel: "indentationModel" },
  // 파일을 끌어 놓으면 경로 글을 끼워 넣지 않고 그 파일을 엶 (에디터 영역 DropZone, 목업 04-13)
  dropIntoEditor: { enabled: false },
  // 정의가 여럿(오버로드 등)이면 첫 곳으로 (엿보기 위젯은 불러오지 않음)
  gotoLocation: { multipleDefinitions: "goto" },
};

// 테마 적용 여부를 외관 변화에 맞춰 다시 계산
export const useEditorTheme = (loaded: boolean): string | null => {
  const [theme, setTheme] = useState<string | null>(null);
  const appearance = useAppearanceStore((state) => `${state.settings.theme}|${state.systemDark}|${state.contrastMore}`);
  useEffect(() => {
    const active = { value: true };
    loaded &&
      void loadMonaco()
        .then(applyEditorTheme)
        .then((name) => active.value && setTheme(name));
    return () => {
      active.value = false;
    };
  }, [loaded, appearance]);
  return theme;
};

/**
 * 선택 끝 아래 떠 있는 "채팅에 첨부 ⌘L" (목업 04-09): 우클릭을 모르는 사람도 선택 → 첨부를 찾게
 * 터미널 선택 버튼과 같은 모양·문구 (L3 28px). 누르는 동안 에디터 포커스·선택을 뺏지 않음
 */
const SelectionActions: React.FC<{ readonly onAttach: () => void }> = ({ onAttach }) => (
  <button
    type="button"
    data-component="SelectionActions"
    onMouseDown={(event) => event.preventDefault()}
    onClick={onAttach}
    className="pointer-events-auto flex h-control-md items-center gap-2 rounded-md px-4 text-callout whitespace-nowrap text-fg glass-l3-sm hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent"
  >
    <Icon concept="attach" size={12} />
    채팅에 첨부
    <Kbd shortcut="chat.focusComposer" />
  </button>
);

/**
 * Monaco 코어 에디터 (ED-01·02): 탭마다 모델 하나, 본문은 모델이 보유
 */
export const MonacoEditor: React.FC<MonacoEditorProps> = ({
  tab,
  hunks,
  onDirtyChange,
  onSave,
  onTextChange,
  onStageHunk,
  onRevertHunk,
  definitions,
}) => {
  // 모델 URI의 작업 공간 구분 (같은 파일을 연 다른 작업 공간과 모델을 나누지 않게)
  const workspaceId = useScope().id;
  const [loaded, setLoaded] = useState(false);
  const [mounted, setMounted] = useState<MountedEditor | null>(null);
  useGutter(mounted, hunks, onStageHunk, onRevertHunk);
  useMarkers(mounted, tab.path);
  useReveal(mounted, tab.path);
  useCursorLine(mounted, tab.path);
  useViewportLine(mounted, tab.path, isMarkdownPath(tab.path));
  useEditorCommands(mounted, tab.path);
  useSearchHighlight(mounted, tab.path);
  useGoToDefinition(mounted, tab.path, definitions);
  const selectionFloat = useSelectionToChat(mounted, tab.path);
  const saveRef = useRef(onSave);
  // 최신 저장 함수 (에디터 명령은 마운트 때 한 번 등록)
  useEffect(() => {
    saveRef.current = onSave;
  }, [onSave]);
  const theme = useEditorTheme(loaded);
  // Tab 키로 포커스 이동: 켜져 있으면 Tab이 다음 요소로
  const tabFocus = useTabFocusStore((state) => state.on);
  useEffect(() => {
    mounted?.editor.updateOptions({ tabFocusMode: tabFocus });
  }, [mounted, tabFocus]);

  useEffect(() => {
    const active = { value: true };
    void loadMonaco().then(() => active.value && setLoaded(true));
    return () => {
      active.value = false;
    };
  }, []);

  // 처음 싣지 않은 언어는 열 때 문법을 불러옴 (불러오면 Monaco가 다시 칠함)
  useEffect(() => void ensureLanguage(languageOf(tab.path)), [tab.path]);

  // 디스크 내용으로 다시 불러오기 (외부 변경·충돌 해결). 마운트 때도: 뒤에 있는 동안 지나간 다시 불러오기를 반영
  // (keepCurrentModel이라 다시 그릴 때 남은 모델을 그대로 써 옛 본문이 보였음)
  useEffect(() => {
    const model = mounted?.editor.getModel();
    const target = { reloadToken: tab.reloadToken, savedText: tab.savedText };
    const text = model ? reloadTextFor(model.getValue(), appliedReload.get(model), target) : null;
    model && text !== null && model.setValue(text);
    model && appliedReload.set(model, tab.reloadToken);
  }, [mounted, tab.reloadToken, tab.savedText]);

  return loaded && theme ? (
    <>
      {selectionFloat && createPortal(<SelectionActions onAttach={selectionFloat.onAttach} />, selectionFloat.node)}
      <Editor
        path={modelPathOf(tab.path, workspaceId)}
        defaultValue={tab.savedText}
        defaultLanguage={languageOf(tab.path)}
        theme={theme}
        keepCurrentModel
        options={EDITOR_OPTIONS}
        onMount={(editor, monaco) => {
          setMounted({ editor, monaco });
          // 앱 메뉴가 ⌘S를 먼저 받지만, 메뉴가 없는 미리보기 환경을 위해 에디터에도 등록
          editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => saveRef.current(editor.getValue()));
          // ⌃⇧M: Tab 키로 포커스 이동 켜고 끄기 (Monaco 기본 동작은 핵심 모듈만 불러와 빠져 있음 — 편집기에 들어가면 Tab으로 못 나왔음)
          editor.addCommand(monaco.KeyMod.WinCtrl | monaco.KeyMod.Shift | monaco.KeyCode.KeyM, toggleTabFocus);
          const node = editor.getContainerDomNode();
          editor.onDidDispose(guardAppShortcuts(node.parentElement ?? node));
        }}
        onChange={(value) => {
          onDirtyChange((value ?? "") !== tab.savedText);
          onTextChange?.(value ?? "");
        }}
      />
    </>
  ) : (
    <DelayedLoading>
      <p className="p-inset-panel text-callout text-fg-tertiary">편집기 불러오는 중…</p>
    </DelayedLoading>
  );
};

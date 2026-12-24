import { DiffEditor } from "@monaco-editor/react";
import type * as MonacoApi from "monaco-editor/editor/editor.api";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Hunk } from "#shared/domain/git.mts";
import { Icon } from "../../theme/icons.tsx";
import { useDiffHunkOverlay } from "./use-diff-hunk-overlay.mts";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { type EditorDiff, useEditorStore } from "../../stores/editor.mts";
import { type WorkspaceScope, useScope } from "../../stores/scope.mts";
import { languageOf } from "../../theme/shiki-theme.mts";
import { type DiffLayout, DiffToolbar } from "./DiffToolbar.tsx";
import { diffModelPathOf, ensureLanguage, loadMonaco } from "./monaco-loader.mts";
import { guardAppShortcuts } from "./app-shortcut-guard.mts";
import { useEditorTheme } from "./MonacoEditor.tsx";
import { EmptyState } from "../../components/ui/EmptyState.tsx";
import { type ChangePosition, changePositionOf, changeRangesOf, diffStateOf } from "./diff-state.mts";

type MonacoDiffEditorProps = {
  readonly path: ProjectPath;
  readonly diff: EditorDiff;
  readonly onOpenFile: () => void;
  // 파일 stage·stage 취소 (작업 트리·stage 비교 탭만). 끝나면 탭이 반대쪽 비교로 바뀜
  readonly onStage?: ((staged: boolean) => Promise<void>) | undefined;
  // 작업 트리 비교의 hunk (목업 08 hunk 머리: 이 변경 stage · 되돌리기). 다른 비교는 빈 목록
  readonly hunks?: readonly Hunk[];
  readonly onStageHunk?: (hunk: Hunk) => void;
  readonly onRevertHunk?: (hunk: Hunk) => void;
};

// 편집기 줄 높이 (옵션과 hunk 알약 위치 계산이 같은 값을 씀)
const LINE_HEIGHT = 20;

// hunk 동작 알약: 수정본 편집기 오른쪽 위, 스크롤 막대 안쪽 (거터 펼침 동작 줄과 같은 말)
const HunkActions: React.FC<{
  readonly top: number;
  readonly onStage: () => void;
  readonly onRevert: (() => void) | null;
}> = ({ top, onStage, onRevert }) => (
  <div
    data-component="DiffHunkActions"
    role="toolbar"
    aria-label="이 변경"
    style={{ top }}
    className="absolute right-6 flex h-control-sm items-center gap-1 rounded-md px-1 font-ui text-caption glass-l3-sm"
  >
    <button
      type="button"
      title="이 부분만 stage (나머지 변경은 그대로)"
      onClick={onStage}
      className="flex h-control-mini items-center gap-1 rounded-xs px-2 text-accent hover:bg-hover"
    >
      <Icon concept="stage" size={12} />이 변경 stage
    </button>
    {onRevert && (
      <button
        type="button"
        title="이 부분의 변경을 버림 (확인 후)"
        onClick={onRevert}
        className="flex h-control-mini items-center gap-1 rounded-xs px-2 text-fg-secondary hover:bg-hover"
      >
        <Icon concept="discard" size={12} />
        되돌리기
      </button>
    )}
  </div>
);

const NO_HUNKS: readonly Hunk[] = [];
// diff 계산 전
const NO_CHANGES: ChangePosition = { index: null, total: 0 };

// 비교 대상 설명: 다른 Git 화면과 같은 용어 "stage" (버튼 "모두 stage"·"unstage", DS 11.13)
const labelOf = (diff: EditorDiff): string =>
  diffStateOf(diff) === "missing"
    ? "비교할 내용 없음"
    : diffStateOf(diff) === "unchanged"
      ? `${diff.staged ? "HEAD ↔ stage" : "stage ↔ 작업 트리"} · 변경 없음`
      : diff.commit
        ? (diff.commit.label ?? `커밋 ${diff.commit.shortHash} · 이전 ↔ 이 커밋`)
        : diff.conflict
          ? // 좁은 검토 패널에서 결정 버튼과 함께 잘리지 않게 짧게 — 전체 문장은 툴팁(CONFLICT_LABEL_TITLE)
            "디스크 ↔ 내 변경"
          : diff.staged
            ? "HEAD ↔ stage"
            : diff.modified === null
              ? "stage ↔ 삭제됨"
              : "stage ↔ 작업 트리";

// 이 너비보다 좁으면 좌우가 양쪽 다 잘려 읽기 어려움: 고르지 않았으면 인라인 (VS Code renderSideBySideInlineBreakpoint 기본값)
const SPLIT_MIN_WIDTH = 900;

// 요소 너비가 기준보다 좁은지 (크기가 바뀔 때마다 다시 판정)
const useNarrow = (ref: React.RefObject<HTMLElement | null>, min: number): boolean => {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const node = ref.current;
    const observer = node ? new ResizeObserver(([entry]) => entry && setNarrow(entry.contentRect.width < min)) : null;
    node && observer?.observe(node);
    return () => observer?.disconnect();
  }, [ref, min]);
  return narrow;
};

// 충돌 비교 머리 전체 문장 (왼쪽·오른쪽이 무엇인지)
const CONFLICT_LABEL_TITLE = "왼쪽: 바뀐 내용(디스크) · 오른쪽: 저장하지 않은 내 변경";

// 충돌 결정 (파일 탭 배너와 같은 동작 — 고르면 비교 탭은 닫히고 파일 탭으로)
const resolveConflict = (path: ProjectPath, choice: "reload" | "keep", scope: WorkspaceScope): void =>
  useEditorStore.of(scope).getState().dispatch({ type: "resolveConflict", path, choice });

/**
 * 읽기 전용 diff (GT-03): 파일 탭과 모델 경로를 분리해 편집 모델과 섞이지 않음
 */
export const MonacoDiffEditor: React.FC<MonacoDiffEditorProps> = ({
  path,
  diff,
  onOpenFile,
  onStage,
  hunks = NO_HUNKS,
  onStageHunk,
  onRevertHunk,
}) => {
  const scope = useScope();
  const [loaded, setLoaded] = useState(false);
  const editorRef = useRef<MonacoApi.editor.IStandaloneDiffEditor | null>(null);
  const [mountedEditor, setMountedEditor] = useState<MonacoApi.editor.IStandaloneDiffEditor | null>(null);
  const [staging, setStaging] = useState(false);
  // 변경 이동 캡슐 (목업 04-10): diff 계산이 끝나거나 커서가 움직일 때 다시 셈
  const [position, setPosition] = useState<ChangePosition>(NO_CHANGES);
  useEffect(() => {
    const modified = mountedEditor?.getModifiedEditor();
    const update = (): void =>
      setPosition(
        changePositionOf(
          changeRangesOf(mountedEditor?.getLineChanges() ?? []),
          modified?.getPosition()?.lineNumber ?? 0,
        ),
      );
    update();
    const diffUpdated = mountedEditor?.onDidUpdateDiff(update);
    const moved = modified?.onDidChangeCursorPosition(update);
    return () => {
      diffUpdated?.dispose();
      moved?.dispose();
    };
  }, [mountedEditor]);
  // 커밋·충돌 비교는 stage 대상이 아님
  // 바뀐 것이 없으면(없는 파일·같은 내용) stage할 것도 없음
  const state = diffStateOf(diff);
  const stageable = onStage !== undefined && !diff.commit && !diff.conflict && state === "changed";
  // 사용자가 고른 보기 (null: 자동 — 좁으면 인라인). 도구 막대는 항상 실제로 보이는 방식을 표시
  const [chosen, setChosen] = useState<DiffLayout | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const narrow = useNarrow(container, SPLIT_MIN_WIDTH);
  const layout: DiffLayout = chosen ?? (narrow ? "inline" : "split");
  const overlay = useDiffHunkOverlay(mountedEditor, onStageHunk ? hunks : NO_HUNKS, layout === "inline", LINE_HEIGHT);
  // 옵션 객체를 고정: 새 객체를 넘기면 다시 그릴 때마다 updateOptions가 불림 (커서 이동·덮개 갱신마다)
  const options = useMemo(
    (): MonacoApi.editor.IDiffEditorConstructionOptions => ({
      readOnly: true,
      originalEditable: false,
      renderSideBySide: layout === "split",
      // Monaco가 스스로 바꾸면 도구 막대 "좌우"와 화면이 어긋남: 판정은 위 useNarrow가 함
      useInlineViewWhenSpaceIsLimited: false,
      fontFamily: "var(--font-mono)",
      fontSize: 13,
      lineHeight: LINE_HEIGHT,
      minimap: { enabled: false },
      scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
      scrollBeyondLastLine: false,
      automaticLayout: true,
    }),
    [layout],
  );
  const theme = useEditorTheme(loaded);
  const side = diff.commit
    ? `commit-${diff.commit.hash}`
    : diff.conflict
      ? "conflict"
      : diff.staged
        ? "staged"
        : "work";

  useEffect(() => {
    const active = { value: true };
    void loadMonaco().then(() => active.value && setLoaded(true));
    return () => {
      active.value = false;
    };
  }, []);
  // 처음 싣지 않은 언어는 열 때 문법을 불러옴
  useEffect(() => void ensureLanguage(languageOf(path)), [path]);

  return (
    <div ref={container} data-component="MonacoDiffEditor" className="flex min-h-0 flex-1 flex-col">
      <DiffToolbar
        label={labelOf(diff)}
        labelTitle={diff.conflict ? CONFLICT_LABEL_TITLE : undefined}
        empty={state === "missing"}
        layout={layout}
        onLayoutChange={setChosen}
        // 충돌 비교는 결정 버튼이 대신함 (파일 탭은 탭 바에 그대로)
        onOpenFile={diff.modified === null || diff.conflict ? null : onOpenFile}
        resolve={
          diff.conflict
            ? {
                onReload: () => resolveConflict(path, "reload", scope),
                onKeep: () => resolveConflict(path, "keep", scope),
              }
            : null
        }
        position={position}
        onNavigate={(target) => {
          editorRef.current?.goToDiff(target);
          editorRef.current?.getModifiedEditor().focus();
        }}
        stage={
          stageable
            ? {
                staged: diff.staged,
                busy: staging,
                onClick: () => {
                  setStaging(true);
                  void onStage(diff.staged).finally(() => setStaging(false));
                },
              }
            : null
        }
      />
      <div className="min-h-0 flex-1">
        {/* 비교할 내용이 없으면 빈 편집기 두 개 대신 이유 (자동 검토는 이 경우 탭을 열지 않음) */}
        {state === "missing" ? (
          <EmptyState
            component="DiffMissing"
            icon="diff"
            title="비교할 변경이 없습니다"
            description="이 파일은 stage에도 작업 트리에도 없습니다. 지워졌거나 아직 만들어지지 않은 파일입니다."
          />
        ) : (
          loaded &&
          theme && (
            <DiffEditor
              // 파일·stage 쪽이 바뀌면 다시 마운트: 라이브러리는 경로가 바뀌어도 이전 모델을 해제하지 않음
              key={`${scope.id}:${side}:${path}`}
              original={diff.original ?? ""}
              modified={diff.modified ?? ""}
              originalModelPath={diffModelPathOf("original", side, path, scope.id)}
              modifiedModelPath={diffModelPathOf("modified", side, path, scope.id)}
              language={languageOf(path)}
              theme={theme}
              // 라이브러리는 모델을 편집기보다 먼저 해제해 Monaco 오류("TextModel got disposed before DiffEditorWidget model got reset")가 남 → 편집기 해제 뒤 직접 해제
              keepCurrentOriginalModel
              keepCurrentModifiedModel
              onMount={(editor) => {
                editorRef.current = editor;
                setMountedEditor(editor);
                const node = editor.getContainerDomNode();
                const unguard = guardAppShortcuts(node.parentElement ?? node);
                // shortcut: Monaco 0.56 diff 편집기는 dispose해도 onDidDispose를 알리지 않고, 개요 막대(테마 변경 구독)를 해제하지 않아
                // 닫은 편집기 DOM이 통째로 남음 → 해제 직전에 개요 막대를 꺼서 먼저 정리. Monaco를 올리면 e2e 누수 검사로 다시 확인
                const dispose = editor.dispose.bind(editor);
                editor.dispose = () => {
                  unguard();
                  editor.updateOptions({ renderOverviewRuler: false });
                  dispose();
                };
                // 비교 편집기의 dispose 시점엔 안쪽 편집기가 아직 모델을 붙들고 있어 남음 → 안쪽 편집기가 모델을 뗀 뒤 해제
                const models = editor.getModel();
                [
                  { inner: editor.getOriginalEditor(), model: models?.original },
                  { inner: editor.getModifiedEditor(), model: models?.modified },
                ].forEach(({ inner, model }) =>
                  inner.onDidDispose(() =>
                    queueMicrotask(
                      // 같은 경로로 다시 마운트한 편집기가 이미 쓰는 모델은 남김
                      () => model && !model.isDisposed() && !model.isAttachedToEditor() && model.dispose(),
                    ),
                  ),
                );
              }}
              options={options}
            />
          )
        )}
      </div>
      {overlay.hunk &&
        onStageHunk &&
        createPortal(
          <HunkActions
            top={overlay.top}
            onStage={() => overlay.hunk && onStageHunk(overlay.hunk)}
            onRevert={onRevertHunk ? () => overlay.hunk && onRevertHunk(overlay.hunk) : null}
          />,
          overlay.node,
        )}
    </div>
  );
};

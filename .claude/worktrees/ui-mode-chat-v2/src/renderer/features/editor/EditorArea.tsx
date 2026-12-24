import type { Hunk } from "#shared/domain/git.mts";
import { TurnReviewBar } from "./TurnReviewBar.tsx";
import { EmptyState } from "../../components/ui/EmptyState.tsx";
import type { IpcError } from "#shared/ipc/rpc.mts";
import { errorToast, useToast } from "../../components/ui/Toast.tsx";
import { failureMessage } from "../../lib/error-text.mts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { DropZone } from "../composer/DropOverlay.tsx";
import { acceptsOpenDrop } from "./drop-open.mts";
import { openablePathOf } from "#shared/domain/html-preview.mts";
import { AlertDialog } from "../../components/ui/AlertDialog.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Kbd } from "../../components/ui/Kbd.tsx";
import { type WorkspaceClient, useGitHunks } from "../../queries/fs.mts";
import { useEditorStore } from "../../stores/editor.mts";
import { requestComposerFocus } from "../../stores/composer-focus.mts";
import { useCloseRequest } from "../../stores/close-request.mts";
import { afterFocusLoss } from "../../lib/focus-fallback.mts";
import { useLayoutStore } from "../../stores/layout.mts";
import { type WorkspaceScope, enteredScope, useScope } from "../../stores/scope.mts";
import { EditorBanner, PendingApprovalBanner, SaveErrorBanner } from "./EditorBanner.tsx";
import { pendingEditLines, pendingEditMessage, pendingEditOf } from "./pending-edit.mts";
import { focusPendingDecision } from "../chat/chat-focus.mts";
import { EditorTabs } from "./EditorTabs.tsx";
import { EditorPathBar } from "./EditorPathBar.tsx";
import { FileGuard } from "./FileGuard.tsx";
import { ImageViewer } from "./ImageViewer.tsx";
import { isImagePath } from "#shared/domain/image-file.mts";
import { MonacoDiffEditor } from "./MonacoDiffEditor.tsx";
import type { DefinitionSource } from "./use-go-to-definition.mts";
import { MonacoEditor } from "./MonacoEditor.tsx";
import { useChatStore } from "../../stores/chat.mts";
import { createConflictAttribution } from "./conflict-attribution.mts";
import { changedByClaude } from "../chat/claude-changes.mts";
import {
  type MarkdownView,
  MarkdownPreview,
  MarkdownToolbar,
  SPLIT_MIN_WIDTH,
  ViewSwitch,
  effectiveView,
  isMarkdownPath,
  nextView,
} from "./MarkdownPreview.tsx";
import { SvgPreview } from "./SvgPreview.tsx";
import { isSvgPath } from "./svg-preview.mts";

// 미리보기가 있는 글 파일 종류
type PreviewKind = "markdown" | "svg";

const previewKindOf = (path: string): PreviewKind | null =>
  isMarkdownPath(path) ? "markdown" : isSvgPath(path) ? "svg" : null;

import { isChord } from "../../lib/keys.mts";
import { cn } from "../../lib/cn.mts";
import { useUsageTabStore } from "../../stores/usage-tab.mts";
import { StaleDiagnosticsBanner } from "../diagnostics/StaleDiagnosticsBanner.tsx";
import { TsCrashedBanner } from "../diagnostics/TsCrashedBanner.tsx";

type EditorAreaProps = {
  readonly client: WorkspaceClient;
  readonly onSave: (path: ProjectPath) => Promise<boolean>;
  readonly onOpenFile: (path: ProjectPath) => void;
  // 저장 전 본문 변경 (TS 진단)
  readonly onTextChange: (path: ProjectPath, text: string) => void;
  // 빈 상태의 동작: 파일 빠른 열기 (⌘P)
  readonly onQuickOpen?: () => void;
  // 프로젝트 루트 (충돌 배너에서 Claude가 바꾼 파일인지 판단)
  readonly root: string;
  // 충돌 비교 탭 열기 (디스크 ↔ 내 변경)
  readonly onCompareConflict: (path: ProjectPath) => void;
  // diff 탭의 파일 stage·stage 취소 (목업 08)
  readonly onStageDiff?: (path: ProjectPath, staged: boolean) => Promise<void>;
  // 사용량 대시보드 내용 (앱 전용 탭, Agent Host 클라이언트가 필요해 밖에서 만듦)
  readonly usageView?: React.ReactNode;
  // 낡은 진단 배너의 TS 서버 재시작 (TS-06)
  readonly onRestartTs?: () => void;
  // TS 서버 멈춤 배너의 로그 보기 (목업 15-03)
  readonly onShowTsLog?: () => void;
};

// 에디터 드롭 영역 이름 (채팅 패널 DropZone과 구분)
const EDITOR_DROP_NAMES = { zone: "EditorDropZone", overlay: "EditorDropOverlay", label: "EditorDropLabel" } as const;

// 빈 에디터 (DS 11.18 빈 상태: 아이콘 + 제목 + 한 줄 설명 + 동작 1개. 아이콘은 빈 대화와 같은 20px)
// 하단 패널만 열려 있으면 이 영역 자체를 접으므로, 검토 패널을 직접 열었을 때만 보임
const EditorEmpty: React.FC<{ readonly onQuickOpen?: (() => void) | undefined }> = ({ onQuickOpen }) => (
  <EmptyState
    component="EditorEmpty"
    icon="fileCode"
    title="열린 파일 없음"
    description="탐색기에서 파일을 고르거나, 이름으로 찾아 여세요"
    actions={
      onQuickOpen && (
        <Button onClick={onQuickOpen}>
          빠른 열기
          <Kbd shortcut="file.quickOpen" className="bg-transparent" />
        </Button>
      )
    }
  />
);

// hunk 하나 stage·되돌리기 (GT-15): 편집 탭 거터와 diff 탭 hunk 머리가 함께 씀
// 성공하면 인덱스·파일 변경 이벤트로 거터·diff·Git 패널이 갱신됨
const useHunkActions = (client: WorkspaceClient, path: ProjectPath, dirty: boolean) => {
  const toast = useToast();
  // 되돌리기 확인 대기 중인 hunk (R3)
  const [pendingRevert, setPendingRevert] = useState<Hunk | null>(null);
  const fail = (action: string) => (result: { ok: true } | { ok: false; error: IpcError }) =>
    result.ok || toast.add(errorToast(failureMessage(action, result.error)));
  const stageHunk = (hunk: Hunk): void =>
    void client.request("git.stageHunk", { path, hunk }).then(fail("이 변경을 stage하지 못했습니다."));
  // 되돌리기: hunk는 저장된 내용 기준이라 저장하지 않은 편집이 있으면 먼저 저장하게 (덮어쓰지 않음)
  const requestRevert = (hunk: Hunk): void =>
    dirty
      ? void toast.add(errorToast("저장하지 않은 변경이 있어 되돌릴 수 없습니다. 먼저 저장한 뒤 다시 시도하세요."))
      : setPendingRevert(hunk);
  const name = path.split("/").at(-1) ?? path;
  const lines = pendingRevert
    ? pendingRevert.newLines > 0
      ? `${pendingRevert.newStart}${pendingRevert.newLines > 1 ? `~${pendingRevert.newStart + pendingRevert.newLines - 1}` : ""}줄`
      : `${pendingRevert.newStart}줄 아래`
    : "";
  // R3: 되돌릴 수 없음, 기본 포커스 취소 (Git 패널 변경 취소와 같은 문법)
  const dialog = (
    <AlertDialog
      open={pendingRevert !== null}
      onOpenChange={(open) => open || setPendingRevert(null)}
      title="이 변경을 되돌릴까요?"
      description={`${name} ${lines}의 변경을 버리고 stage된 내용으로 되돌립니다. 다른 변경은 그대로입니다. 이 작업은 되돌릴 수 없습니다.`}
      confirmLabel="되돌리기"
      destructive
      onConfirm={() =>
        pendingRevert &&
        void client
          .request("git.revertHunk", { path, hunk: pendingRevert })
          .then(fail("이 변경을 되돌리지 못했습니다."))
      }
    />
  );
  return { stageHunk, requestRevert, dialog };
};

// 파일 탭 편집기 + 거터 변경 표시 (저장된 내용 기준 hunk)
const FileEditor: React.FC<
  Omit<React.ComponentProps<typeof MonacoEditor>, "hunks"> & { readonly client: WorkspaceClient }
> = ({ client, ...props }) => {
  const path = props.tab.path;
  const { stageHunk, requestRevert, dialog } = useHunkActions(client, path, props.tab.dirty);
  const definitions = useMemo<DefinitionSource>(
    () => ({
      find: async (from, line, column) => {
        const result = await client.request("ts.definition", { path: from, line, column });
        return result.ok ? result.value : [];
      },
      read: async (target) => {
        const result = await client.request("fs.readFile", { path: target });
        return result.ok ? result.value : null;
      },
    }),
    [client],
  );
  return (
    <>
      <MonacoEditor
        {...props}
        hunks={useGitHunks(client, path)}
        onStageHunk={stageHunk}
        onRevertHunk={requestRevert}
        definitions={definitions}
      />
      {dialog}
    </>
  );
};

// diff 탭 (작업 트리 비교면 hunk 머리에 stage·되돌리기, 목업 08)
const DiffTab: React.FC<
  Omit<React.ComponentProps<typeof MonacoDiffEditor>, "hunks" | "onStageHunk" | "onRevertHunk"> & {
    readonly client: WorkspaceClient;
  }
> = ({ client, ...props }) => {
  // 같은 파일을 편집 탭에서 고치는 중이면 되돌리기 전에 저장하게
  const dirty = useEditorStore((state) => state.tabs.some((tab) => tab.key === props.path && tab.dirty));
  const { stageHunk, requestRevert, dialog } = useHunkActions(client, props.path, dirty);
  const work = !props.diff.staged && !props.diff.commit && !props.diff.conflict && props.diff.modified !== null;
  const hunks = useGitHunks(client, props.path);
  return (
    <>
      <MonacoDiffEditor {...props} hunks={work ? hunks : []} onStageHunk={stageHunk} onRevertHunk={requestRevert} />
      {dialog}
    </>
  );
};

/**
 * 검토 패널의 에디터 영역: 탭 + 충돌 배너 + Monaco 또는 파일 안내
 */
// 탭을 닫아 포커스가 사라지면 다음 활성 편집기로, 파일 탭이 없으면 입력창으로 (VS Code는 다음 편집기)
const focusAfterClose = (scope: WorkspaceScope): void =>
  afterFocusLoss(() => {
    const { tabs, active, dispatch } = useEditorStore.of(scope).getState();
    const next = tabs.find((item) => item.key === active);
    next && !next.diff ? dispatch({ type: "focus", path: next.path }) : requestComposerFocus();
  });

export const EditorArea: React.FC<EditorAreaProps> = ({
  client,
  onSave,
  onOpenFile,
  onTextChange,
  onQuickOpen,
  root,
  onCompareConflict,
  onStageDiff,
  usageView,
  onRestartTs,
  onShowTsLog,
}) => {
  const scope = useScope();
  const editorApi = useEditorStore.useApi();
  const closeRequestApi = useCloseRequest.useApi();
  const usage = useUsageTabStore();
  const tabs = useEditorStore((state) => state.tabs);
  const active = useEditorStore((state) => state.active);
  const dispatch = useEditorStore((state) => state.dispatch);
  const layoutDispatch = useLayoutStore((state) => state.dispatch);
  const tab = tabs.find((item) => item.key === active);
  // 이 파일을 바꾸려고 승인을 기다리는 도구 (목업 06-01): 편집하기 전에 알 수 있게
  const pendingEdit = useChatStore((state) =>
    tab && !tab.diff ? pendingEditOf(state.approvals, `${root}/${tab.path}`) : null,
  );
  // 충돌 배너에서 "누가" 바꿨는지: 최근 턴에서 Claude가 이 파일을 편집했으면 Claude, 한 번 밝혀지면 그 충돌 동안 유지
  const liveByClaude = useChatStore((state) => {
    const last = state.turns.at(-1);
    return tab?.conflict && last ? changedByClaude(Object.values(last.tools), root, tab.path) : false;
  });
  const [attribute] = useState(createConflictAttribution);
  const byClaude = attribute(tab?.conflict ?? null, liveByClaude);
  // 탭 유무를 레이아웃에 알림: 탭 없이 하단만 열리면 에디터 영역을 접음 (DS 10.1)
  // 파일을 열거나(탐색기·팔레트·대화 링크) 다른 탭을 고르면 사용량 탭은 뒤로 — 연 파일이 바로 보이게 (닫기는 제외)
  useEffect(
    () =>
      editorApi.subscribe((state, previous) => {
        const opened =
          (state.active !== previous.active && state.tabs.length >= previous.tabs.length) ||
          state.focusRequest !== previous.focusRequest ||
          state.reveal !== previous.reveal;
        // 사용량 탭은 전역: 숨겨진 작업 공간에서 열린 파일(자동 검토)로 내리지 않게 들어간 범위만
        opened && enteredScope() === scope && useUsageTabStore.getState().active && useUsageTabStore.getState().hide();
      }),
    [editorApi, scope],
  );
  // 사용량 탭도 탭으로 셈 (파일 탭이 없어도 검토 영역을 접지 않음)
  const tabCount = tabs.length + (usage.open ? 1 : 0);
  useEffect(() => layoutDispatch({ type: "editorTabs", count: tabCount }), [tabCount, layoutDispatch]);
  // 저장 안 한 탭을 닫으려 할 때 확인할 경로 (DS 목업 UnsavedChangesDialog). diff 탭은 편집이 없어 바로 닫음
  const [pendingClose, setPendingClose] = useState<ProjectPath | null>(null);
  const closeTab = useCallback(
    (key: string): void => {
      dispatch({ type: "close", key });
      focusAfterClose(scope);
    },
    [dispatch, scope],
  );
  const requestClose = useCallback(
    (key: string): void => {
      const target = tabs.find((item) => item.key === key);
      target?.dirty && !target.diff ? setPendingClose(target.path) : closeTab(key);
    },
    [tabs, closeTab],
  );
  // ⌘W: 포커스가 편집기에 있을 때 활성 탭 닫기 (저장 안 한 탭은 확인)
  useEffect(
    () =>
      closeRequestApi.subscribe((state, previous) => {
        const key = editorApi.getState().active;
        state.token !== previous.token && state.target === "editor" && key !== null && requestClose(key);
      }),
    [requestClose, closeRequestApi, editorApi],
  );
  const pendingName = pendingClose?.split("/").at(-1) ?? "";
  // 모두 닫기에서 확인할 저장 안 한 파일들 (VS Code "모두 닫기"처럼 한 번에 묻기)
  const [pendingCloseAll, setPendingCloseAll] = useState<readonly ProjectPath[] | null>(null);
  // 여러 탭 닫기 (포커스는 마지막에 한 번만 옮김). keep에 든 탭은 남김
  const closeAllTabs = useCallback(
    (keep: ReadonlySet<string> = new Set()): void => {
      editorApi
        .getState()
        .tabs.filter((item) => !keep.has(item.key))
        .forEach((item) => dispatch({ type: "close", key: item.key }));
      focusAfterClose(scope);
    },
    [editorApi, dispatch, scope],
  );
  const requestCloseAll = useCallback((): void => {
    const dirty = tabs.filter((item) => item.dirty && !item.diff).map((item) => item.path);
    dirty.length > 0 ? setPendingCloseAll(dirty) : closeAllTabs();
  }, [tabs, closeAllTabs]);
  const closeAllCount = pendingCloseAll?.length ?? 0;
  // 마크다운·SVG 탭의 보기 방식 (탭마다 기억, 새 탭은 그 형식에서 마지막으로 고른 방식 — 목업 04-07 "파일 형식별로 기억")
  const [views, setViews] = useState<Readonly<Record<string, MarkdownView>>>({});
  const [lastView, setLastView] = useState<Readonly<Partial<Record<PreviewKind, MarkdownView>>>>({});
  const areaRef = useRef<HTMLDivElement>(null);
  const [areaWidth, setAreaWidth] = useState(0);
  useEffect(() => {
    const node = areaRef.current;
    const observer = new ResizeObserver(([entry]) => entry && setAreaWidth(entry.contentRect.width));
    node && observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const wide = areaWidth >= SPLIT_MIN_WIDTH;
  const previewKind = tab !== undefined && !tab.diff && tab.kind === "text" ? previewKindOf(tab.path) : null;
  const markdown = previewKind !== null;
  const view: MarkdownView =
    tab && previewKind ? effectiveView(views[tab.path] ?? lastView[previewKind], wide) : "source";
  const setView = (next: MarkdownView): void => {
    tab && setViews((current) => ({ ...current, [tab.path]: next }));
    previewKind && setLastView((current) => ({ ...current, [previewKind]: next }));
  };
  const viewSwitch = {
    view,
    onViewChange: setView,
    splitDisabled: !wide,
    kind: previewKind === "svg" ? "SVG" : "마크다운",
  };
  const imageBarSwitch = previewKind === "svg" && view === "preview";
  return (
    <div
      ref={areaRef}
      data-component="EditorArea"
      className="flex min-h-0 flex-1 flex-col"
      // ⌘⇧V: 마크다운·SVG 보기 방식 순환 (Monaco보다 먼저 받음)
      onKeyDownCapture={(event) => {
        const toggle = markdown && isChord(event.nativeEvent, "CmdOrCtrl+Shift+V");
        toggle && event.preventDefault();
        toggle && event.stopPropagation();
        toggle && setView(nextView(view, wide));
      }}
    >
      {/* 파일을 끌어 놓으면 열기 (목업 04-13, VS Code·Xcode 관례): 탐색기 파일 행 · Finder 파일 */}
      <DropZone
        accepts={(event) => acceptsOpenDrop([...event.dataTransfer.types])}
        label="놓아서 열기"
        icon="folderOpen"
        names={EDITOR_DROP_NAMES}
        // 여럿이면 파일마다 탭 (폴더는 열 수 없음)
        onProjectItems={(items) =>
          items.filter((item) => !item.dir).forEach((item) => onOpenFile(item.path as ProjectPath))
        }
        // 프로젝트 밖 파일은 절대 경로 탭으로
        onFiles={(files) =>
          files
            .map((file) => (hasAdeBridge() ? window.ade.getPathForFile(file) : ""))
            .forEach((absolute) => {
              const path = absolute ? openablePathOf(absolute, root) : null;
              path && onOpenFile(path);
            })
        }
      >
        {tabCount > 0 && (
          <EditorTabs
            tabs={tabs}
            active={active}
            onActivate={(key) => {
              usage.hide();
              dispatch({ type: "activate", key });
            }}
            onClose={requestClose}
            onCloseAll={requestCloseAll}
            onPin={(key) => dispatch({ type: "pin", key })}
            onNewFile={() => {
              usage.hide();
              dispatch({ type: "untitledOpened" });
            }}
            appTab={
              usage.open
                ? { label: "사용량", active: usage.active, onActivate: usage.show, onClose: usage.close }
                : null
            }
          />
        )}
        {usage.open && usage.active && usageView}
        {/* 사용량 탭을 보는 동안 파일 편집기는 숨김만 (커서·스크롤 유지) */}
        <div className={cn("flex min-h-0 flex-1 flex-col", usage.open && usage.active && "hidden")}>
          {/* 활성 파일의 전체 경로: 탭은 이름만이라 같은 이름 파일도 어느 것인지 여기서 보임 */}
          {tab && <EditorPathBar path={tab.path} untitled={tab.untitled} />}
          {/* 턴 변경 차례 검토 (목업 14-04): 요약 카드에서 연 파일이면 "이 턴의 변경 n / m" */}
          {tab && <TurnReviewBar path={tab.path} />}
          {/* 낡은 진단 (TS-06, 목업 15-02 ②): 파일 탭을 볼 때 에디터 위 (사용량 탭을 보는 동안은 이 영역째 숨음) */}
          {/* TS 서버 멈춤 (목업 15-11): 낡은 진단보다 먼저 — 멈춘 동안은 낡은 진단 배너를 겹쳐 띄우지 않음 */}
          {tab && !tab.diff && onRestartTs && <TsCrashedBanner onRestart={onRestartTs} onShowLog={onShowTsLog} />}
          {tab && !tab.diff && onRestartTs && <StaleDiagnosticsBanner variant="editor" onRestart={onRestartTs} />}
          {tab?.conflict && (
            <EditorBanner
              conflict={tab.conflict}
              byClaude={byClaude}
              onCompare={() => onCompareConflict(tab.path)}
              onReload={() => dispatch({ type: "resolveConflict", path: tab.path, choice: "reload" })}
              onKeep={() => dispatch({ type: "resolveConflict", path: tab.path, choice: "keep" })}
            />
          )}
          {tab && pendingEdit && (
            <PendingApprovalBanner
              message={pendingEditMessage(pendingEdit.tool, pendingEditLines(tab.savedText, pendingEdit.tool))}
              onShow={focusPendingDecision}
            />
          )}
          {/* 충돌이 먼저 (충돌을 풀어야 저장할 수 있음) */}
          {tab?.saveError && !tab.conflict && (
            <SaveErrorBanner message={tab.saveError} onRetry={() => void onSave(tab.path)} />
          )}
          <div className="flex min-h-0 flex-1 flex-col">
            {!tab ? (
              <EditorEmpty onQuickOpen={onQuickOpen} />
            ) : tab.diff ? (
              <DiffTab
                key={tab.key}
                client={client}
                path={tab.path}
                diff={tab.diff}
                onOpenFile={() => onOpenFile(tab.path)}
                onStage={onStageDiff && ((staged) => onStageDiff(tab.path, staged))}
              />
            ) : tab.kind === "text" ? (
              <>
                {/* SVG 미리보기만 볼 때는 이미지 막대 끝에 전환을 둠 (목업 04-06: 막대 하나 — 두 줄로 쌓이면 그림 자리만 줄어듦) */}
                {markdown && !imageBarSwitch && <MarkdownToolbar {...viewSwitch} />}
                {/* 분할은 소스 | 미리보기 50:50 (목업 04-07). 미리보기 중에도 편집기는 그대로 둠 (커서·스크롤·실행 취소 유지) */}
                <div className={cn("flex min-h-0 flex-1", view === "split" ? "flex-row" : "flex-col")}>
                  <div
                    className={cn(
                      "flex min-h-0 min-w-0 flex-1 flex-col",
                      view === "preview" && "hidden",
                      view === "split" && "border-r border-separator",
                    )}
                  >
                    <FileEditor
                      key={tab.path}
                      client={client}
                      tab={tab}
                      onDirtyChange={(dirty) => dispatch({ type: "edited", path: tab.path, dirty })}
                      onSave={() => void onSave(tab.path)}
                      onTextChange={(text) => onTextChange(tab.path, text)}
                    />
                  </div>
                  {view !== "source" && previewKind === "svg" && (
                    <SvgPreview
                      key={tab.path}
                      path={tab.path}
                      fallback={tab.savedText}
                      trailing={imageBarSwitch ? <ViewSwitch {...viewSwitch} /> : undefined}
                    />
                  )}
                  {view !== "source" && previewKind === "markdown" && (
                    <MarkdownPreview
                      key={tab.path}
                      path={tab.path}
                      fallback={tab.savedText}
                      syncWithEditor={view === "split"}
                      editable={view === "preview"}
                      onRevealLine={(line) => {
                        // 미리보기만 보고 있었으면 소스가 보이게 (넓으면 분할)
                        view === "preview" && setView(wide ? "split" : "source");
                        dispatch({ type: "reveal", path: tab.path, line, column: 1 });
                      }}
                    />
                  )}
                </div>
              </>
            ) : isImagePath(tab.path) ? (
              // 이미지(ED-04)는 바이너리·용량 초과 안내 대신 미리보기
              <ImageViewer key={tab.path} tab={tab} root={root} />
            ) : (
              <FileGuard tab={tab} root={root} />
            )}
          </div>
        </div>
        <AlertDialog
          open={pendingClose !== null}
          onOpenChange={(open) => open || setPendingClose(null)}
          title={`${pendingName}의 변경 사항을 저장할까요?`}
          description="저장하지 않으면 마지막 저장 이후의 변경 사항이 사라집니다."
          confirmLabel="저장"
          defaultFocus="confirm"
          extraAction={{
            label: "저장 안 함",
            onClick: () => pendingClose && closeTab(pendingClose),
          }}
          onConfirm={() => {
            const path = pendingClose;
            // 저장에 실패하면 탭을 닫지 않음 (오류는 토스트)
            path && void onSave(path).then((saved) => saved && closeTab(path));
          }}
        />
        <AlertDialog
          open={pendingCloseAll !== null}
          onOpenChange={(open) => open || setPendingCloseAll(null)}
          title={
            closeAllCount === 1
              ? `${pendingCloseAll?.[0]?.split("/").at(-1) ?? ""}의 변경 사항을 저장할까요?`
              : `저장하지 않은 파일 ${closeAllCount}개의 변경 사항을 저장할까요?`
          }
          description="저장하지 않으면 마지막 저장 이후의 변경 사항이 사라집니다."
          confirmLabel={closeAllCount === 1 ? "저장" : "모두 저장"}
          defaultFocus="confirm"
          extraAction={{ label: "저장 안 함", onClick: () => closeAllTabs() }}
          onConfirm={() => {
            const paths = pendingCloseAll ?? [];
            // 저장에 실패한 탭은 남김 (오류는 토스트)
            void Promise.all(paths.map((path) => onSave(path))).then((results) =>
              closeAllTabs(new Set(paths.filter((_, index) => !results[index]))),
            );
          }}
        />
      </DropZone>
    </div>
  );
};

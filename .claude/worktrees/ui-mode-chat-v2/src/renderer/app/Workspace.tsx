import { type WorkspaceScope, chatOf, chatScopeFor, useScope } from "../stores/scope.mts";
import { useChatCommands } from "../stores/chat-actions.mts";
import { openConnectedChatTab, resumeOrActivate } from "../features/chat-tabs/chat-tabs.mts";
import { ChatTabStrip } from "../features/chat-tabs/ChatTabStrip.tsx";
import { useChatTabs } from "../features/chat-tabs/chat-tabs.mts";
import { ResourceStatusItem } from "../features/resources/ResourceStatusItem.tsx";
import { type ChatTabShared, ChatTabView } from "./ChatTabView.tsx";
import { onScopeEvent } from "../ipc/main-events.mts";
import { TabFocusAnnouncer, TabFocusStatusItem } from "../features/editor/TabFocusStatusItem.tsx";
import { billingModeOf } from "#shared/domain/cli.mts";
import { setBillingMode } from "../stores/billing.mts";
import { useBranchActions } from "../features/git/use-branch-actions.mts";
import { useQueryClient } from "@tanstack/react-query";
import { failureMessage } from "../lib/error-text.mts";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { SessionListItem } from "#shared/domain/session.mts";
import { TsLogSheet } from "../features/diagnostics/TsLogSheet.tsx";
import { useUsageTabStore } from "../stores/usage-tab.mts";
import { type GitCommand, requestGitCommand } from "../stores/git-command.mts";
import type { ShortcutId } from "#shared/shortcuts.mts";
import { withAppCommands } from "#shared/domain/skill.mts";
import { AppShell } from "../components/layout/AppShell.tsx";
import { errorToast, useToast } from "../components/ui/Toast.tsx";
import type { PtyCommands, PtyEvent } from "#shared/ipc/pty.contract.mts";
import { BottomPanel } from "../features/bottom-panel/BottomPanel.tsx";
import { TerminalPanel } from "../features/terminal/TerminalPanel.tsx";
import { EditorArea } from "../features/editor/EditorArea.tsx";
import { useEditorController } from "../features/editor/use-editor-controller.mts";
import { ExplorerPanel } from "../features/explorer/ExplorerPanel.tsx";
import { GitPanel } from "../features/git/GitPanel.tsx";
import { SearchPanel } from "../features/search/SearchPanel.tsx";
import { buildConflictRequest } from "#shared/domain/conflict-request.mts";
import { buildReviewRequests, securityReviewRequestOf } from "#shared/domain/review-request.mts";
import type { PullRequestInfo } from "#shared/domain/pr.mts";
import { useReviewPrefs } from "../stores/review-prefs.mts";
import { readReviewRecord, reviewRecordKeyOf, useReviewRecords } from "../stores/review-records.mts";
import { historyOf, recordLocalCheck, startReview } from "#shared/domain/review-record.mts";
import { type PlanChecks, isOpenPlan, newPlan, prToRecordOf } from "#shared/domain/plan.mts";
import { useShipStatus } from "../features/chat/use-ship-status.mts";
import { useRepoSettings } from "../stores/repo-settings.mts";
import { buildPrRequest } from "#shared/domain/pr-request.mts";
import { UsageStatusItem } from "../features/usage/UsageStatusItem.tsx";
import { McpStatusItem } from "../features/statusbar/McpStatusItem.tsx";
import { CliStatusItem } from "../features/statusbar/CliStatusItem.tsx";
import { WatcherStatusItem } from "../features/statusbar/WatcherStatusItem.tsx";
import { ContextCostItem } from "../features/usage/ContextCost.tsx";
import { type SessionsPanelProps, SessionsPanel } from "../features/sessions/SessionsPanel.tsx";
import { RsshPanel } from "../features/rssh/RsshPanel.tsx";
import { type AttachmentActions } from "../features/composer/attachment-actions.mts";
import { useOpenBridge } from "../stores/open-bridge.mts";
import { useSelectionBridge } from "../stores/selection-bridge.mts";
import { projectPathOf } from "#shared/domain/html-preview.mts";
import { invokeMain } from "../features/explorer/use-path-actions.mts";
import { useSkills } from "../queries/skills.mts";
import { useSessions } from "../queries/sessions.mts";
import { CommandPalette } from "../features/palette/CommandPalette.tsx";
import { JobsStatusItem, JobsTab } from "../features/bottom-panel/JobsTab.tsx";
import { UsageDashboard } from "../features/usage/UsageDashboard.tsx";
import { useClaudeEditClock } from "../features/diagnostics/stale-diagnostics.mts";
import { usePreflight } from "../features/start/Preflight.tsx";
import { PREFLIGHT_COMMAND } from "../features/start/preflight-model.mts";
import type { AgentCommands } from "#shared/ipc/agent.contract.mts";
import type { AgentEvent } from "#shared/domain/agent.mts";
import { ProblemsTab } from "../features/diagnostics/ProblemsTab.tsx";
import { TsStatusItem } from "../features/diagnostics/TsStatusItem.tsx";
import { useDiagnosticsController } from "../features/diagnostics/use-diagnostics.mts";
import type { RestartNotice } from "../features/diagnostics/ts-model.mts";
import { diffKeyOf, useEditorStore } from "../stores/editor.mts";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { useLayoutStore } from "../stores/layout.mts";
import { runLabelOf, useTerminalStore } from "../stores/terminal.mts";
import { usePonytailPrefs } from "../stores/ponytail-prefs.mts";
import { queryKeys } from "../queries/workspace-events.mts";
import { requestCommitFocus } from "../stores/commit-focus.mts";
import { useChatStore } from "../stores/chat.mts";
import { projectNameOf } from "../features/start/start-model.mts";
import { useHostClient } from "../ipc/use-host-client.mts";
import { hasAdeBridge } from "../lib/runtime.mts";
import { openSettings } from "../features/settings/open-settings.mts";
import type { ProjectSwitcherProps } from "../features/titlebar/ProjectSwitcher.tsx";
import {
  type WorkspaceClient,
  useGitStatus,
  usePrLastGood,
  useWatcherRestart,
  useWatcherStatus,
  useWorkspaceEvents,
} from "../queries/fs.mts";
import { changedFileCount } from "../features/git/git-model.mts";
import { useLayoutSync } from "../stores/use-layout-sync.mts";
import { HOST_IDLE_LABEL, hostIssueText, useHostPing } from "../useHostPing.mts";
import { WorkspaceStatusBar } from "./WorkspaceStatusBar.tsx";
import { useChatConfigStore } from "../stores/chat-config.mts";
import { WorkspaceRailSlot } from "../features/workspaces/WorkspaceRail.tsx";
import { WorkspacesGrid } from "../features/workspaces/WorkspacesGrid.tsx";
import { ContextLine } from "../features/workspaces/ContextLine.tsx";
import { NewWorkspaceSheet } from "../features/workspaces/NewWorkspaceSheet.tsx";
import { WorkspaceDialogs } from "../features/workspaces/WorkspaceDialogs.tsx";
import { WorkspaceAttentionToasts } from "../features/workspaces/WorkspaceAttentionToasts.tsx";
import { ParallelUsageWarning } from "../features/workspaces/ParallelUsageWarning.tsx";
import { openNewWorkspaceSheet, useIsEntered, useWorkspacesStore } from "../features/workspaces/use-workspaces.mts";
import { isMultiWorkspace, selfInfoOf } from "../features/workspaces/workspace-model.mts";
import { runWorkspaceCommand } from "../features/workspaces/workspace-actions.mts";
import { PlanFrame } from "../features/plan/PlanFrame.tsx";
import { recordMerge } from "../features/plan/plan-close.mts";
import { useMergeSheet } from "../features/plan/use-merge-sheet.mts";
import { openPlanChat } from "../features/plan/plan-chat.mts";
import { startPlanReview } from "../features/plan/plan-review.mts";
import { checkCommandsOf, runPlanChecks } from "../features/plan/plan-checks.mts";
import { planKeyOf, readPlan, updatePlan, usePlan } from "../stores/plans.mts";
import { useGitMarkRecorder } from "../features/chat/use-git-marks.mts";
import { noteAppCommit, noteAppPush } from "../stores/git-marks.mts";
import { HOST_LABEL, restartHost, useHostRecoveryStore } from "../features/statusbar/host-recovery.mts";
import {
  useCommitMessageGenerator,
  usePaletteShortcuts,
  useCloseGuardSync,
  useViewStateSync,
  usePreviewCommands,
  useUsageThresholdAlerts,
} from "./workspace-hooks.mts";
import { LoadingText } from "../components/ui/Spinner.tsx";
import { PreviewPane } from "../features/preview/PreviewPane.tsx";
import {
  OVERLAY_H,
  OVERLAY_W,
  PREVIEW_MIN_W,
  overlayRectOf,
  seeThroughOf,
  usePreviewStore,
} from "../features/preview/preview-model.mts";
import { useOverlayDock } from "../features/preview/use-overlay-dock.mts";
import { OverlayResizeHandle } from "../features/preview/OverlayResizeHandle.tsx";
import { OverlayChatHeader } from "../features/preview/OverlayChatHeader.tsx";
import { useViewPrefs } from "../stores/view-prefs.mts";
import { cn } from "../lib/cn.mts";

// 대화 목록을 아직 못 받음 (같은 빈 배열: 탭에 넘기는 값이 매번 바뀌지 않게)
const NO_SESSIONS: readonly SessionListItem[] = [];

// 패널 자리 표시 (연결 전 등)
const Placeholder: React.FC<{ readonly title: React.ReactNode }> = ({ title }) => (
  <div className="flex flex-1 items-center justify-center text-callout text-fg-tertiary">{title}</div>
);

// 열린 프로젝트 화면: 레이아웃 복원이 끝난 뒤 셸을 그림 (defaultLayout 적용)
// 팔레트 Git 명령 → Git 패널이 실행할 동작 (KX·KY)
// 팔레트 "작업 공간:" 명령 → 작업 공간 메뉴 동작 (설계 10장)
const WORKSPACE_PALETTE: Readonly<Partial<Record<ShortcutId, string>>> = {
  "workspace.archive": "archive",
  "workspace.remove": "remove",
  "workspace.syncBase": "syncBase",
  "workspace.merge": "merge",
  "workspace.reveal": "reveal",
  "workspace.detach": "detach",
  "workspace.rename": "rename",
  "workspace.note": "note",
};

const PALETTE_GIT_COMMANDS: Readonly<Partial<Record<ShortcutId, GitCommand>>> = {
  "git.push": "push",
  "git.pull": "pull",
  "git.stageAll": "stageAll",
  "git.pullRequest": "pr",
};

// 로그인 터미널: claude를 입력만 해 두고 실행은 사용자가 ⏎ (사전 점검·턴 실패 안내·설정 창 공용, 목업 12-03b)
// ponytail 플러그인 명령 (기획 4.3: ADE는 settings.json을 직접 쓰지 않음)
const PONYTAIL_TERMINAL: Readonly<Partial<Record<ShortcutId, string>>> = {
  "ponytail.install":
    "claude plugin marketplace add DietrichGebert/ponytail && claude plugin install ponytail@ponytail",
  "ponytail.enable": "claude plugin enable ponytail@ponytail",
  "ponytail.disable": "claude plugin disable ponytail@ponytail",
};

const openLoginTerminal = (scope: WorkspaceScope): void => {
  PREFLIGHT_COMMAND.loggedOut && useTerminalStore.of(scope).getState().queueInput(PREFLIGHT_COMMAND.loggedOut);
  useLayoutStore.of(scope).getState().dispatch({ type: "bottomTab", tab: "terminal", reveal: true });
};

export const Workspace: React.FC<{
  readonly root: string;
  readonly bridged: boolean;
  readonly client: WorkspaceClient;
  readonly switcher: ProjectSwitcherProps;
  // 열자마자 이어서 열 대화 (대화 분기 6.6)
  readonly resumeOnOpen?: string | null;
}> = ({ root, bridged, client, switcher, resumeOnOpen = null }) => {
  // 이 화면 트리가 속한 작업 공간 (화면 하나에 작업 공간 여러 개 — 스토어·Host·이벤트가 모두 이 범위)
  const scope = useScope();
  const restored = useLayoutSync(root, bridged);
  useWorkspaceEvents(client);
  // 대화 타임라인 Git 표식 (설계 4.9): 커밋·푸시·PR 시점을 대화에
  useGitMarkRecorder(client);
  const toast = useToast();
  const showError = useCallback((message: string) => void toast.add(errorToast(message)), [toast]);
  // 연속 크래시로 재시작을 멈춘 Host: 상태 바에서 다시 시작 (알림은 앱 수준 HostStoppedToasts)
  const stoppedHosts = useHostRecoveryStore((state) => state.stopped);
  const editor = useEditorController(client, showError, root);
  // 끝난 동작 알림 (이동·휴지통·경로 복사 등): 완료 아이콘 — 오류만 아이콘이 있던 것을 의도별로 (목업 13-08)
  const notify = useCallback((title: string) => void toast.add({ title, type: "success" }), [toast]);
  const watcherStatus = useWatcherStatus(client);
  const restartWatcherRequest = useWatcherRestart(client);
  // 다시 시작해도 폴링이면 원인을 알림
  const restartWatcher = useCallback(
    () =>
      void restartWatcherRequest().then((status) =>
        status?.mode === "native"
          ? notify("파일 감시를 다시 시작했습니다")
          : showError(`파일 감시를 다시 시작하지 못했습니다: ${status?.reason ?? "파일·Git 프로세스 응답 없음"}`),
      ),
    [restartWatcherRequest, notify, showError],
  );
  const openFileInEditor = editor.openFile;
  const openFile = useCallback((path: ProjectPath) => void openFileInEditor(path), [openFileInEditor]);
  // 탐색기: 한 번 클릭은 미리보기 탭, 두 번 클릭·새로 만든 파일은 고정 (목업 04)
  const openFromExplorer = useCallback(
    (path: ProjectPath, preview = false) => void openFileInEditor(path, false, preview),
    [openFileInEditor],
  );
  const openDiff = editor.openDiff;
  // 브랜치 명령 (GT-09): 배송 상태 전환·대화 안 브랜치 동작
  const branchActions = useBranchActions(client);
  // 재시작 결과 (목업 15-05·06): 오류가 남았으면 [오류 보기]로 문제 탭
  const onTsRestarted = useCallback(
    (notice: RestartNotice) =>
      void toast.add({
        title: notice.title,
        type: notice.remaining ? "warning" : "success",
        ...(notice.remaining
          ? {
              timeout: 6_000,
              actionProps: {
                children: "오류 보기",
                onClick: () =>
                  useLayoutStore.of(scope).getState().dispatch({ type: "bottomTab", tab: "problems", reveal: true }),
              },
            }
          : {}),
      }),
    [scope, toast],
  );
  const diagnostics = useDiagnosticsController(client, showError, onTsRestarted);
  const restartTs = diagnostics.restart;
  // Claude가 고친 파일·시각 (낡은 진단 판단, TS-06)
  useClaudeEditClock(root);
  const layoutDispatch = useLayoutStore((state) => state.dispatch);
  const editorDispatch = useEditorStore((state) => state.dispatch);
  const showProblems = () => layoutDispatch({ type: "bottomTab", tab: "problems", reveal: true });
  // 문제 위치로 이동: 파일을 열고 커서 이동 (열기 전에 요청해 두면 에디터가 뜰 때 적용)
  const openProblem = useCallback(
    (path: ProjectPath, line: number, column: number) => {
      editorDispatch({ type: "reveal", path, line, column });
      void openFileInEditor(path);
    },
    [editorDispatch, openFileInEditor],
  );
  // 터미널 Host는 처음 필요할 때 연결 (하단 패널을 열었거나, 탭이 있거나, 대화에서 터미널 실행을 요청함)
  // 한 번 연결하면 계속 유지 (패널을 닫아도 셸·개발 서버는 돌아야 함)
  const bottomOpen = useLayoutStore((state) => !state.collapsed.bottom);
  const terminalRequested = useTerminalStore((state) => state.tabs.length > 0 || state.pendingRun !== null);
  const [terminalWanted, setTerminalWanted] = useState(false);
  const wantsTerminal = terminalWanted || bottomOpen || terminalRequested;
  // 그리는 중에 맞춤 (효과로 미루면 패널을 연 첫 프레임에 연결이 한 번 늦음)
  wantsTerminal !== terminalWanted && setTerminalWanted(true);
  const pty = useHostClient<PtyCommands, PtyEvent>("pty", wantsTerminal);
  // 터미널 프로세스(pty Host)가 죽으면 열린 탭의 셸도 끝남 — 다시 연결된 Host엔 그 셸이 없어 탭이 입력을 받지 않던 것 (MQ)
  useEffect(
    () =>
      hasAdeBridge()
        ? onScopeEvent(
            scope,
            (event) =>
              event.type === "host.crashed" && event.host === "pty" && useTerminalStore.of(scope).getState().hostLost(),
          )
        : undefined,
    [scope],
  );
  const agent = useHostClient<AgentCommands, AgentEvent>("agent");
  // Workspace Host는 이 화면이 뜰 때 이미 연결돼 있음 (끊기면 앱 수준에서 다시 열어 새로 마운트)
  const workspaceConnection = useMemo(() => ({ status: "connected" as const, client }), [client]);
  const pings = useHostPing({ agent, pty, workspace: workspaceConnection });
  const preflight = usePreflight();
  // 비용 표시를 로그인 방식(구독·API 키)에 맞춤
  const billing = billingModeOf(preflight.info);
  useEffect(() => setBillingMode(billing), [billing]);
  // 보이는 대화 탭이 하는 일 (대화 목록·Git 패널·팔레트·작업 탭에서): 탭 화면이 걸어 둔 제어
  const activeChat = useCallback(() => useChatCommands.of(chatOf(scope)).getState().commands, [scope]);
  // 탐색기 파일을 보이는 대화 탭에 첨부 (FM-07)
  const attachProjectFile = useCallback(
    (path: ProjectPath) => useSelectionBridge.of(scope).getState().onAttachFile?.(path),
    [scope],
  );
  // 터미널 출력 링크 등이 파일을 그 줄로 열 수 있게 (줄이 없으면 그냥 열기)
  useEffect(() => {
    useOpenBridge.of(scope).setState({
      root,
      openAt: (path, line, column) =>
        line === null ? void openFileInEditor(path) : openProblem(path, line, column ?? 1),
    });
    return () => useOpenBridge.of(scope).setState({ root: null, openAt: null });
  }, [scope, root, openFileInEditor, openProblem]);
  // 대화 탭 화면이 사라지면 선택 다리도 비움
  useEffect(
    () => () => useSelectionBridge.of(scope).setState({ onAdd: null, onAttach: null, onAttachFile: null }),
    [scope],
  );
  const skills = useSkills(agent.status === "connected" ? agent.client : null, root);
  // 앱 명령을 더한 팔레트 목록 (/permissions·/clear·/resume)
  const appSkills = useMemo(() => withAppCommands(skills), [skills]);
  // 계획 리뷰에 더할 수 있는 스킬 (앱 명령은 빼고 설치된 스킬만)
  const reviewSkillNames = useMemo(() => skills.map((skill) => skill.name), [skills]);
  // @ 파일 멘션 검색 (UX 4): 실패하면 빈 목록
  const searchFiles = useCallback(
    async (query: string, limit: number): Promise<readonly string[]> => {
      const result = await client.request("fs.search", { query, limit });
      return result.ok ? result.value : [];
    },
    [client],
  );
  // 입력창 @ 멘션은 폴더도 (끝이 "/")
  const searchMentions = useCallback(
    async (query: string, limit: number): Promise<readonly string[]> => {
      const result = await client.request("fs.search", { query, limit, dirs: true });
      return result.ok ? result.value : [];
    },
    [client],
  );
  const chatReady = agent.status === "connected" && preflight.state === "ok";
  // 이 화면의 작업 공간 (설계 PARALLEL-WORKTREE-UX): 작업 진행 줄 기준·메뉴
  const selfId = useScope().id;
  const selfWorkspace = useWorkspacesStore((state) => selfInfoOf(state.snapshot, selfId));
  const multiWorkspace = useWorkspacesStore((state) => isMultiWorkspace(state.snapshot));
  // 모든 작업 공간 개요 (설계 4.7): 층 2를 대신함
  const overviewOpen = useWorkspacesStore((state) => state.snapshot.overview);
  const entered = useIsEntered();
  // 한글 설명 → 영어 작업 공간 이름 (Haiku, 6.1)
  const suggestWorkspaceName = useCallback(
    async (text: string): Promise<string | null> => {
      const result =
        agent.status === "connected" ? await agent.client.request("workspace.slug", { cwd: root, text }) : null;
      return result?.ok ? result.value.slug : null;
    },
    [agent, root],
  );
  // 지금 대화를 이 메시지까지 복제 (새 작업 공간으로 분기, 6.6)
  const forkChatSession = useCallback(
    async (upToMessageId: string | null): Promise<string | null> => {
      // 보이는 대화 탭의 대화
      const visibleChat = useChatStore.of(chatOf(scope)).getState();
      const sessionId = visibleChat.session?.id ?? visibleChat.resumed?.sessionId ?? null;
      const result =
        sessionId && agent.status === "connected"
          ? await agent.client.request("sessions.fork", {
              cwd: root,
              sessionId,
              title: `${visibleChat.history?.firstPrompt?.slice(0, 60) ?? "대화"} (분기)`,
              ...(upToMessageId ? { upToMessageId } : {}),
            })
          : null;
      return result?.ok ? result.value.sessionId : null;
    },
    [scope, agent, root],
  );
  const modelSummary = useChatConfigStore(
    (state) => `${state.settings.model}${state.settings.effort ? ` · ${state.settings.effort}` : ""}`,
  );
  // 완료 Toast (설계 9장, 설정 — 기본 끔)
  const [doneToast, setDoneToast] = useState(false);
  useEffect(() => {
    bridged &&
      void window.ade
        .invoke("settings.get", {})
        .then((result) => result.ok && setDoneToast(result.value.workspaces.doneToast));
  }, [bridged]);
  // PR 코드 리뷰 (Git 패널 [코드 리뷰]·⌥⌘R): 새 대화에서 리뷰 스킬마다 한 턴씩 — 뒤 요청은 대기열에서 차례를 기다림
  // 확인·수정은 그 대화의 ReviewFlowBar 버튼으로 이어감. 대화 탭이 자기 새 대화·보내기로 부름
  const reviewSkills = useReviewPrefs((state) => state.skills);
  const selfBase = selfWorkspace?.base ?? null;
  const requestPrReviewWith = useCallback(
    (start: () => Promise<boolean>, send: (text: string) => Promise<void>) =>
      (pr: Pick<PullRequestInfo, "number">): void => {
        // 같은 PR의 지난 리뷰 기록으로 회차별 범위 (CR-03·04)
        const recordKey = reviewRecordKeyOf(root, pr.number);
        const reviews = buildReviewRequests(pr, reviewSkills, historyOf(readReviewRecord(recordKey)));
        void (async () => {
          // 기준 브랜치 대비 민감 경로가 바뀌었으면 보안 리뷰 한 턴 더 (CR-08, 못 읽으면 붙이지 않음)
          const ship = reviews.length > 0 ? await client.request("git.shipInfo", { base: selfBase }) : null;
          const security = ship?.ok ? securityReviewRequestOf(ship.value.changed, reviewSkills) : null;
          const requests = security ? [...reviews, security] : reviews;
          const started = reviews.length > 0 && (await start());
          // 요청 때 HEAD: 리뷰가 끝나면 "마지막 리뷰 커밋"이 됨 (못 읽으면 기록 없이 리뷰만)
          const head = started ? await client.request("git.log", { count: 1 }) : null;
          const sha = head?.ok ? head.value[0]?.hash : undefined;
          sha && useReviewRecords.getState().update(recordKey, (record) => startReview(record, sha));
          started &&
            (await requests.reduce<Promise<void>>(
              (previous, text) => previous.then(() => send(text)),
              Promise.resolve(),
            ));
        })();
      },
    [reviewSkills, root, client, selfBase],
  );
  // Git 패널에서: 새 대화 탭에서 리뷰 (지금 대화와 섞지 않음)
  const requestPrReview = useCallback(
    (pr: Pick<PullRequestInfo, "number">): void =>
      void openConnectedChatTab(scope).then(
        (commands) => commands && requestPrReviewWith(async () => true, commands.send)(pr),
      ),
    [scope, requestPrReviewWith],
  );
  // 분기한 작업 공간 (설계 6.6): 첫 탭이 복제한 대화를 이어서 엶 (한 번)
  const [resumeOnWake] = useState(() => (bridged ? resumeOnOpen : null));
  // ⌘P "다른 곳에 있음"으로 들어온 뒤 그 파일 열기
  useEffect(
    () =>
      bridged
        ? onScopeEvent(scope, (event) => {
            event.type === "workspaces.openFile" && void openFile(event.path as ProjectPath);
          })
        : undefined,
    [scope, bridged, openFile],
  );
  // 팔레트 "작업 공간:" 명령 (지금 작업 공간 기준)
  useEffect(
    () =>
      bridged
        ? onScopeEvent(scope, (event) => {
            const command = event.type === "menu.command" ? event.command : null;
            const id = scope.id;
            const action = command ? WORKSPACE_PALETTE[command] : undefined;
            action && runWorkspaceCommand(action, id);
          })
        : undefined,
    [scope, bridged],
  );
  const agentClient = agent.status === "connected" ? agent.client : null;
  // 커맨드 팔레트 (UX 5B): 처음 입력값, 닫혀 있으면 null. ⌘K 전체, ⌘P 파일만
  const [paletteInput, setPaletteInput] = useState<string | null>(null);
  // 권한 규칙 시트 (목업 14-12): 권한 모드 메뉴 "권한 규칙 관리…"
  const [rulesOpen, setRulesOpen] = useState(false);
  // TS 로그 시트 (목업 15-03): 상태 바 TS 메뉴·멈춤 배너에서
  const [tsLogOpen, setTsLogOpen] = useState(false);
  // 팔레트 전용 명령 (⌘K): 메뉴·단축키 없이 이름으로 찾는 화면 — TS 서버 재시작(목업 02-14) · 권한 규칙 · 사용량 대시보드
  useEffect(
    () =>
      bridged
        ? onScopeEvent(scope, (event) => {
            const command = event.type === "menu.command" ? event.command : null;
            command === "ts.restart" && void restartTs();
            command === "claude.loginTerminal" && openLoginTerminal(scope);
            // ponytail 설치·켜기·끄기는 claude plugin 명령을 터미널에서 (사용자가 출력을 봄, PT-03·04)
            const plugin = command ? (PONYTAIL_TERMINAL[command] ?? null) : null;
            plugin && useTerminalStore.getState().requestRun({ label: runLabelOf(plugin), command: plugin });
            plugin &&
              useLayoutStore.of(scope).getState().dispatch({ type: "bottomTab", tab: "terminal", reveal: true });
            plugin && usePonytailPrefs.getState().refreshUntilChanged();
            command === "ponytail.board" && void window.ade.invoke("ponytail.openBoard", {});
            command === "chat.permissionRules" && setRulesOpen(true);
            command === "usage.dashboard" && useUsageTabStore.getState().show();
            command === "usage.dashboard" && useLayoutStore.of(scope).getState().dispatch({ type: "fileOpened" });
            // Git 동작: Git 패널을 열고(이미 보이면 그대로 — activity는 다시 누르면 닫힘) 패널이 버튼과 같은 길로 실행
            const git = command ? (PALETTE_GIT_COMMANDS[command] ?? null) : null;
            const layout = useLayoutStore.of(scope).getState();
            git &&
              (layout.activity !== "git" || layout.collapsed.side) &&
              layout.dispatch({ type: "activity", activity: "git" });
            git && requestGitCommand(git);
            // 커밋 메시지로 (AI 생성까지) — 턴 변경 요약의 "커밋…"과 같은 길
            const message = command === "git.commitMessage" || command === "git.generateMessage";
            message &&
              (layout.activity !== "git" || layout.collapsed.side) &&
              layout.dispatch({ type: "activity", activity: "git" });
            message && requestCommitFocus(command === "git.generateMessage");
          })
        : undefined,
    [scope, bridged, restartTs],
  );
  const sessions = useSessions(agentClient, root).data ?? NO_SESSIONS;
  // MCP 서버 다시 연결 (목업 14-13): 보이는 대화 탭의 Claude에서 (바뀐 상태는 session.mcp 이벤트로)
  const reconnectMcp = useCallback(
    async (name: string): Promise<string | null> =>
      (await activeChat()?.reconnectMcp(name)) ?? "Claude에 연결되어 있지 않습니다.",
    [activeChat],
  );
  usePaletteShortcuts(bridged, setPaletteInput);
  usePreviewCommands(bridged);
  const uiMode = usePreviewStore((state) => state.on);
  const overlayOpen = usePreviewStore((state) => state.overlay === "open");
  const previewDispatch = usePreviewStore((state) => state.dispatch);
  // 이어가기 (사이드 목록·⌘K·겹친 대화 팝오버 공용): 대화가 바뀌면 UI 모드에서 겹친 대화를 펼침 (V2 C9)
  const resumeHere = useCallback(
    (sessionId: string): void =>
      void resumeOrActivate(scope, sessionId).then((switched) => {
        const preview = usePreviewStore.of(scope).getState();
        switched && preview.on && preview.dispatch({ type: "overlay", open: true });
      }),
    [scope],
  );
  const {
    measure: measureOverlay,
    pane: overlayPane,
    dock: overlayDock,
    width: overlayWidth,
    height: overlayHeight,
  } = useOverlayDock();
  // 핸들을 끄는 동안 크기(저장 전) · 더블클릭 복원 때만 크기 전환 (V2 3.7)
  const [overlayDrag, setOverlayDrag] = useState<number | null>(null);
  const [overlayAnimate, setOverlayAnimate] = useState(false);
  const overlayDrawn = {
    width: overlayDock === "right" ? (overlayDrag ?? overlayWidth) : overlayWidth,
    height: overlayDock === "bottom" ? (overlayDrag ?? overlayHeight) : overlayHeight,
  };
  const pickMode = usePreviewStore((state) => state.pickMode);
  const pickRect = usePreviewStore((state) => state.pick?.rect ?? null);
  // 선택 중·대상이 대화와 겹치면 투과 (C3)
  const overlaySeeThrough = seeThroughOf({
    pickMode,
    pick: pickRect,
    // shortcut: 배너 높이 무시(머리 32px만 뺌), 어긋남이 보이면 PreviewPane frame 크기를 스토어로
    overlay: overlayRectOf(
      { width: overlayPane.width, height: overlayPane.height - 32 },
      { dock: overlayDock, ...overlayDrawn },
    ),
  });
  const overlayBounds =
    overlayDock === "right"
      ? { min: OVERLAY_W.min, max: Math.max(OVERLAY_W.min, Math.min(OVERLAY_W.max, overlayPane.width - PREVIEW_MIN_W)) }
      : { min: OVERLAY_H.minPx, max: Math.max(OVERLAY_H.minPx, OVERLAY_H.max * overlayPane.height) };
  const commitOverlaySize = (px: number, animate: boolean): void => {
    setOverlayAnimate(animate);
    useViewPrefs
      .getState()
      .set(
        overlayDock === "right"
          ? { overlayChatWidth: Math.round(px) }
          : { overlayChatHeight: Math.min(OVERLAY_H.max, Math.max(0.2, px / overlayPane.height)) },
      );
  };
  useCloseGuardSync(bridged);
  useViewStateSync(bridged);
  // 확인 전(undefined)에는 저장소로 봄: 열자마자 버튼이 사라졌다 나타나지 않게
  const repo = useGitStatus(client).data !== null;
  // 저장소가 아니면 인덱스가 비어 diff가 "파일 전체 추가"로 보임: 파일 자체를 엶
  const reviewChange = useCallback(
    // 자동 열기라 실패해도 오류 토스트 없음 (사용자가 요청한 동작이 아님)
    (path: ProjectPath, staged: boolean) => (repo ? openDiff(path, staged, true, true) : openFileInEditor(path, true)),
    [repo, openDiff, openFileInEditor],
  );
  // 계획 파일은 고정 탭으로 (자동 열기라 실패해도 오류 토스트 없음)
  const openPlan = useCallback((path: ProjectPath) => openFileInEditor(path, true), [openFileInEditor]);
  const usageSettings = useUsageThresholdAlerts(toast);
  const usageThresholds = usageSettings.thresholds;
  const usageSuggestSwitch = usageSettings.suggestSwitch;
  const generateCommitMessage = useCommitMessageGenerator(client, agentClient, root);
  const queryClient = useQueryClient();
  // diff 탭에서 파일 stage·stage 취소 (목업 08): 같은 자리에서 반대쪽 비교로 바뀜 — 검토 → stage가 탭 안에서 끝남
  const stageDiff = useCallback(
    async (path: ProjectPath, staged: boolean): Promise<void> => {
      const result = await client.request(staged ? "git.unstage" : "git.stage", { paths: [path] });
      result.ok ||
        showError(failureMessage(staged ? "stage를 취소하지 못했습니다." : "stage하지 못했습니다.", result.error));
      await queryClient.invalidateQueries({ queryKey: queryKeys.gitStatus });
      const key = diffKeyOf(path, staged);
      result.ok && (await openDiff(path, !staged, true, true, key));
      // 반대쪽이 diff가 아니면(미추적 새 파일은 파일 자체로 엶) 남은 탭을 닫음
      result.ok && useEditorStore.of(scope).getState().dispatch({ type: "close", key });
    },
    [scope, client, showError, queryClient, openDiff],
  );
  // 턴 변경 요약 카드 동작 (M4-06): 작업 공간 것만, 대화 동작은 대화 탭이 채움
  const turnActions = useMemo(
    (): ChatTabShared["turnActions"] => ({
      repo,
      root,
      loadStat: async (paths) => {
        const result = await client.request("git.diffStat", { paths: [...paths] });
        return result.ok ? result.value.map((entry) => ({ ...entry, path: entry.path as ProjectPath })) : null;
      },
      review: (path) => void openDiff(path, false),
      open: openFile,
      stageAll: async (paths) => {
        const result = await client.request("git.stage", { paths: [...paths] });
        result.ok || showError(failureMessage("stage하지 못했습니다.", result.error));
        // 감시 이벤트를 기다리지 않음: "커밋…"으로 넘어갔을 때 Staged 목록이 이미 맞아야 함
        await queryClient.invalidateQueries({ queryKey: queryKeys.gitStatus });
      },
      // 이미 Git 패널이 열려 있으면 그대로 (같은 액티비티를 다시 고르면 사이드 패널이 접힘)
      commit: () => {
        const { activity: current, collapsed, dispatch } = useLayoutStore.of(scope).getState();
        (current !== "git" || collapsed.side) && dispatch({ type: "activity", activity: "git" });
        requestCommitFocus();
      },
      revert: async (paths) => {
        const result = await client.request("git.discard", { paths: [...paths], staged: true });
        result.ok || showError(failureMessage("되돌리지 못했습니다.", result.error));
        await queryClient.invalidateQueries({ queryKey: queryKeys.gitStatus });
      },
      openInBrowser: (target) => {
        const path = projectPathOf(target, root);
        void (
          path === null
            ? Promise.resolve("프로젝트 안의 HTML 파일만 브라우저로 열 수 있습니다.")
            : invokeMain(() => window.ade.invoke("fs.openInBrowser", { root, path }))
        ).then((error) => error && showError(error));
      },
      // 이 메시지까지의 대화로 새 작업 공간 분기 (설계 6.6)
      ...(repo
        ? {
            forkToWorkspace: (upTo: string | null, prompt: string) =>
              openNewWorkspaceSheet("", { upToMessageId: upTo, point: prompt }),
          }
        : {}),
      openPermissionRules: () => setRulesOpen(true),
      usageThresholds,
      usageSuggestSwitch,
      showJobs: () => useLayoutStore.of(scope).getState().dispatch({ type: "bottomTab", tab: "jobs", reveal: true }),
      openLoginTerminal: () => openLoginTerminal(scope),
      restartTs: () => void restartTs(),
      runInTerminal: (command, sourceId) => {
        useTerminalStore
          .getState()
          .requestRun({ label: runLabelOf(command), command, ...(sourceId ? { sourceId } : {}) });
        useLayoutStore.of(scope).getState().dispatch({ type: "bottomTab", tab: "terminal", reveal: true });
      },
      openAt: (path, line) => (line === null ? openFile(path) : openProblem(path, line, 1)),
    }),
    [
      scope,
      repo,
      client,
      queryClient,
      root,
      openDiff,
      openFile,
      showError,
      usageThresholds,
      usageSuggestSwitch,
      openProblem,
      restartTs,
    ],
  );
  // 첨부 미리보기 동작 (4.4): 파일 앞부분 읽기, 에디터 열기, 업로드 파일 Finder에서
  const attachmentActions = useMemo(
    (): AttachmentActions => ({
      readFile: async (path) => {
        const result = await client.request("fs.readFile", { path: path as ProjectPath });
        return result.ok ? result.value : null;
      },
      openFile: (path) => openFile(path as ProjectPath),
      reveal: (path) =>
        void invokeMain(() => window.ade.invoke("attachments.reveal", { path })).then(
          (error) => error && showError(error),
        ),
    }),
    [client, openFile, showError],
  );
  const name = projectNameOf(root);
  const activity = useLayoutStore((state) => state.activity);
  // 액티비티 바 Git 배지: 변경 파일 수
  const gitStatus = useGitStatus(client).data;
  const gitFiles = gitStatus?.files;
  const gitChanges = useMemo(() => changedFileCount(gitFiles ?? []), [gitFiles]);
  // 대화 목록 (사이드 패널·겹친 대화 팝오버가 같은 값)
  const sessionsPanelProps = {
    client: agent.status === "connected" ? agent.client : null,
    cwd: root,
    currentBranch: gitStatus?.branch.head ?? null,
    onResume: resumeHere,
    onNewChat: () => void activeChat()?.newChat(),
    onError: showError,
    onNotify: notify,
    onArchived: (title: string, undo: () => void) =>
      void toast.add({
        title: "대화를 보관함",
        type: "success",
        description: title,
        actionProps: { children: "되돌리기", onClick: undo },
      }),
  } satisfies Omit<SessionsPanelProps, "lead" | "openInTabs">;
  // 대화 탭: 막대·탭 화면 (작업 공간이 넘기는 것은 탭이 모두 같이 씀)
  const chatTabs = useChatTabs();
  const currentBranch = gitStatus?.branch?.head ?? null;
  // 검사 실행 (계획표 검증 행·Git 패널 [로컬 검증]이 같은 길, 목업 24-09·24-10b): 채팅 없이 Host가 직접, 자동 실행 없음
  const planKey = currentBranch ? planKeyOf(root, currentBranch) : null;
  const plan = usePlan(planKey);
  const [checking, setChecking] = useState<readonly string[] | null>(null);
  // 계획이 없을 때 이 창에서 마지막으로 돌린 PR 검사 (PR 기록에는 통과 여부만 남아 실패한 명령 이름은 여기서)
  const [prChecks, setPrChecks] = useState<{ readonly pr: number; readonly checks: PlanChecks } | null>(null);
  const runChecks = useCallback(
    async (pr: number | null): Promise<PlanChecks | null> => {
      const current = planKey ? readPlan(planKey) : null;
      const open = isOpenPlan(current) ? current : null;
      const commands = checkCommandsOf(useRepoSettings.getState().settings.checkCommands, open?.extraChecks ?? []);
      // 명령이 없으면 저장소 설정에서 정하게
      if (commands.length === 0) {
        openSettings("git");
        return null;
      }
      setChecking(commands);
      const checks = await runPlanChecks(client, commands);
      setChecking(null);
      if (!checks) {
        showError("검사를 실행하지 못했습니다.");
        return null;
      }
      // 계획이 있으면 계획에, 없으면 PR 기록에
      open && planKey && updatePlan(planKey, (latest) => latest && { ...latest, checks });
      !open &&
        pr !== null &&
        useReviewRecords.getState().update(reviewRecordKeyOf(root, pr), (record) => recordLocalCheck(record, checks));
      !open && pr !== null && setPrChecks({ pr, checks });
      return checks;
    },
    [planKey, client, root, showError],
  );
  const requestLocalCheck = useCallback(
    (pr: Pick<PullRequestInfo, "number">) => void runChecks(pr.number),
    [runChecks],
  );
  const planOpen = isOpenPlan(plan);
  // 지금 브랜치의 출시 정보: PR(계획표 PR·병합 행, 계획에 PR 번호 기록) · 찾은 기준 브랜치 · 안 올린 커밋 (리뷰 행)
  const shipInput =
    useShipStatus(client, selfBase, selfWorkspace !== null && !selfWorkspace.isPrimary).view?.input ?? null;
  const shipPr = shipInput?.pr ?? null;
  const reviewBase = shipInput?.base ?? selfBase;
  const unpushed = shipInput?.unpushed ?? 0;
  // 계획 리뷰 (목업 24-11): 계획표 [코드 리뷰]·Git 패널 [코드 리뷰]가 같은 길, 버튼으로만 시작
  const beginPlanReview = useCallback(
    (pr: number | null): void => {
      planKey &&
        void startPlanReview({
          scope,
          key: planKey,
          root,
          client,
          base: reviewBase,
          pr,
          unpushed,
          // 모델 제안 (R3): 연결이 없거나 실패하면 제안 없이 (규칙 스킬만으로 리뷰)
          suggest: async (changed, chosen) => {
            const result = agentClient
              ? await agentClient.request(
                  "review.suggestSkills",
                  {
                    cwd: root,
                    changed: changed.slice(0, 500).map((path) => path.slice(0, 500)),
                    skills: skills
                      .slice(0, 300)
                      .map((skill) => ({ name: skill.name, description: skill.description.slice(0, 2000) })),
                    chosen: [...chosen],
                  },
                  { timeoutMs: 30_000 },
                )
              : null;
            return result?.ok ? result.value.suggested : [];
          },
          showError,
        });
    },
    [planKey, scope, root, client, reviewBase, unpushed, agentClient, skills, showError],
  );
  const openReviewPr = shipPr && (shipPr.state === "open" || shipPr.state === "draft") ? shipPr.number : null;
  // Git 패널 [코드 리뷰]: 계획이 있으면 계획 리뷰, 없으면 지금처럼 새 대화 탭에서 PR 리뷰
  const requestReview = useCallback(
    (pr: Pick<PullRequestInfo, "number">): void =>
      planKey && isOpenPlan(readPlan(planKey)) ? beginPlanReview(pr.number) : requestPrReview(pr),
    [planKey, beginPlanReview, requestPrReview],
  );
  // 기록은 지금 브랜치에서 확인한 PR로만 (PR 조회는 브랜치를 바꿔도 새 답이 올 때까지 옛 값을 줌)
  const checkedPr = usePrLastGood(currentBranch);
  const recordPr = prToRecordOf(plan, checkedPr?.lookup.pr ?? null, checkedPr?.head ?? null, currentBranch);
  useEffect(() => {
    planKey &&
      recordPr !== null &&
      updatePlan(planKey, (current) =>
        isOpenPlan(current) && current.pr === null ? { ...current, pr: recordPr } : current,
      );
  }, [planKey, recordPr]);
  // PR 요청 채팅: 계획이 있으면 마무리 PR·병합 단계에 붙인 새 채팅, 없으면 지금처럼 새 대화 탭
  const openShipChat = useCallback(async () => {
    const current = planKey ? readPlan(planKey) : null;
    return planKey && isOpenPlan(current)
      ? ((await openPlanChat(scope, planKey, "ship", "step"))?.commands ?? null)
      : openConnectedChatTab(scope);
  }, [planKey, scope]);
  // 팔레트 "PR 만들기·수정"과 같은 길: Git 패널을 열고 조회가 끝난 뒤 시트
  const openGitPr = useCallback(() => {
    const layout = useLayoutStore.of(scope).getState();
    (layout.activity !== "git" || layout.collapsed.side) && layout.dispatch({ type: "activity", activity: "git" });
    requestGitCommand("pr");
  }, [scope]);
  // 병합 시트 (목업 24-12): 계획표 PR·병합 행과 Git 패널 병합 전 점검 카드가 같은 시트, 계획이 없어도
  const worktreeId = selfWorkspace && !selfWorkspace.isPrimary ? selfWorkspace.id : null;
  const mergeSheet = useMergeSheet({
    client,
    root,
    branch: currentBranch,
    base: reviewBase,
    plan: planOpen ? plan : null,
    pr: shipPr && (shipPr.state === "open" || shipPr.state === "draft") ? shipPr : null,
    unpushed,
    workspaceId: worktreeId,
    onOpenDiff: (path, mergeBase) =>
      mergeBase ? void editor.openBaseDiff(path as ProjectPath, mergeBase) : reviewChange(path as ProjectPath, false),
    showError,
  });
  // 계획의 PR이 (GitHub 등에서) 병합된 걸 보면: 원장에 남기고 워크트리면 계획을 닫음 (ADE 병합과 같은 id라 한 번만)
  useEffect(() => {
    currentBranch &&
      shipPr?.state === "merged" &&
      isOpenPlan(plan) &&
      plan.pr === shipPr.number &&
      recordMerge({
        root,
        branch: currentBranch,
        pr: shipPr,
        base: reviewBase,
        head: null,
        bypass: null,
        worktree: worktreeId !== null,
      });
  }, [currentBranch, shipPr, plan, root, reviewBase, worktreeId]);
  const localChecks = {
    running: checking !== null,
    checks: planOpen ? plan.checks : (prChecks?.checks ?? null),
    pr: planOpen ? null : (prChecks?.pr ?? null),
  };
  const chatTabShared = useMemo(
    (): Omit<ChatTabShared, "resumeOnOpen"> => ({
      client,
      root,
      workspaceAgent: agent,
      showError,
      preflight,
      skills: appSkills,
      sessions,
      searchFiles: searchMentions,
      attachmentActions,
      branchActions,
      currentBranch,
      selfWorkspace,
      multiWorkspace,
      repo,
      turnActions,
      openFile,
      reviewChange,
      openPlan,
      requestPrReview: requestPrReviewWith,
      requestPlanReview: beginPlanReview,
      rulesOpen,
      setRulesOpen,
    }),
    [
      client,
      root,
      agent,
      showError,
      preflight,
      appSkills,
      sessions,
      searchMentions,
      attachmentActions,
      branchActions,
      currentBranch,
      selfWorkspace,
      multiWorkspace,
      repo,
      turnActions,
      openFile,
      reviewChange,
      openPlan,
      requestPrReviewWith,
      beginPlanReview,
      rulesOpen,
    ],
  );
  return restored ? (
    <>
      <TabFocusAnnouncer />
      {/* 창에 하나뿐인 시트·대화상자·알림은 들어가 있는 작업 공간에서만 (숨긴 작업 공간이 겹쳐 띄우지 않게) */}
      {entered && (
        <>
          <NewWorkspaceSheet
            suggestName={suggestWorkspaceName}
            modelSummary={modelSummary}
            forkSession={forkChatSession}
          />
          <WorkspaceDialogs />
          <WorkspaceAttentionToasts showDone={doneToast} />
          <ParallelUsageWarning />
        </>
      )}
      <AppShell
        rail={<WorkspaceRailSlot />}
        contextLine={overviewOpen ? null : <ContextLine />}
        {...(overviewOpen && entered ? { overview: <WorkspacesGrid /> } : {})}
        projectName={name}
        switcher={switcher}
        onOpenPalette={() => setPaletteInput("")}
        branch={gitStatus?.branch}
        // 레일이 있으면 이 작업 공간 설정, 없으면 전역 (목업 12-E)
        onOpenSettings={() => openSettings(undefined, multiWorkspace ? "workspace" : "global")}
        activityBadges={{ git: gitChanges }}
        side={
          activity === "sessions" ? (
            <SessionsPanel {...sessionsPanelProps} />
          ) : activity === "rssh" ? (
            <RsshPanel showError={showError} />
          ) : activity === "search" ? (
            <SearchPanel client={client} root={root} showError={showError} notify={notify} onOpenMatch={openProblem} />
          ) : activity === "git" ? (
            <GitPanel
              client={client}
              root={root}
              onOpenDiff={(path, staged) => void editor.openDiff(path, staged)}
              onOpenCommitDiff={(path, hash, shortHash) => void editor.openCommitDiff(path, hash, shortHash)}
              onOpenRangeDiff={(path, from, to, label) => void editor.openRangeDiff(path, from, to, label)}
              onOpenFile={(path) => void editor.openFile(path)}
              // 충돌 해결은 새 대화 탭에서 (지금 대화와 섞지 않음)
              onResolveConflicts={
                chatReady
                  ? async (paths) => {
                      const commands = await openShipChat();
                      commands && (await commands.send(buildConflictRequest(paths)));
                    }
                  : undefined
              }
              // 커밋만 했으면 다음 할 일(푸시)을 토스트에서 바로 (목업 08-07)
              onCommitted={(hash, pushed, push) => {
                noteAppCommit(hash);
                pushed && noteAppPush(Date.now());
                void toast.add({
                  title: pushed ? `커밋하고 푸시함 · ${hash}` : `커밋함 · ${hash}`,
                  type: "success",
                  ...(push ? { actionProps: { children: "푸시", onClick: push } } : {}),
                });
              }}
              // 어디로 갔는지 + PR이 없으면 다음 할 일 바로가기 (목업 08-09 "푸시함 · origin/feat/login-form" [PR 만들기])
              onPushed={({ target, canCreatePr }) => {
                noteAppPush(Date.now());
                void toast.add({
                  title: target ? `푸시함 · ${target}` : "푸시함",
                  type: "success",
                  ...(canCreatePr
                    ? {
                        actionProps: {
                          children: "PR 만들기",
                          onClick: openGitPr,
                        },
                      }
                    : {}),
                });
              }}
              // 받은 게 없으면 할 일이 없었다는 설명이라 아이콘 없이
              onPulled={(updated) =>
                void toast.add(
                  updated ? { title: "원격 변경을 받음", type: "success" } : { title: "이미 최신 상태입니다" },
                )
              }
              onGenerateMessage={generateCommitMessage}
              onRequestReview={chatReady ? requestReview : undefined}
              onRequestLocalCheck={requestLocalCheck}
              localChecks={localChecks}
              // PR 만들기·수정은 새 대화 탭에서 (코드 리뷰와 같은 길): 지금 대화는 그대로 둠
              onRequestPr={async (ctx) => {
                const commands = await openShipChat();
                commands && (await commands.send(buildPrRequest(ctx)));
                return commands !== null;
              }}
              plan={planOpen ? plan : null}
              onRunPlanChecks={() => runChecks(null)}
              onCreatePlan={() => planKey && updatePlan(planKey, () => newPlan("", Date.now()))}
              onMerge={mergeSheet.available ? mergeSheet.open : undefined}
            />
          ) : (
            <ExplorerPanel
              client={client}
              root={root}
              projectName={name}
              onOpenFile={openFromExplorer}
              onAttachToChat={attachProjectFile}
              // 폴더에서 새 셸: 탭 이름은 폴더 이름 (같은 셸 여러 개 중 어느 폴더인지)
              onOpenTerminal={(dir) => {
                useTerminalStore
                  .getState()
                  .requestRun({ label: dir.split("/").at(-1) ?? dir, command: "", cwd: `${root}/${dir}` });
                useLayoutStore.of(scope).getState().dispatch({ type: "bottomTab", tab: "terminal", reveal: true });
              }}
              showError={showError}
              notify={notify}
            />
          )
        }
        chat={
          <>
            <TsLogSheet client={client} open={tsLogOpen} onOpenChange={setTsLogOpen} />
            {mergeSheet.sheet}
            {/* UI 모드: 대화 열 자리에 프리뷰 (설계 3.1), 대화 탭은 그 위에 겹침 (3.5) — 늘 같은 틀이라 다시 마운트 없음 */}
            <div ref={measureOverlay} className="relative flex min-h-0 min-w-0 flex-1 flex-col">
              {uiMode && (
                <PreviewPane
                  onOpenTerminal={() => {
                    const layout = useLayoutStore.of(scope).getState();
                    layout.dispatch({ type: "bottomTab", tab: "terminal", reveal: true });
                    // 하단이 이미 열려 있어도 접힌 검토 열은 펼침
                    useLayoutStore.of(scope).getState().collapsed.review &&
                      layout.dispatch({ type: "collapsedChanged", pane: "review", collapsed: false });
                  }}
                />
              )}
              {/* 대화 탭 (작업 공간 하나에 Claude 대화 여러 개): 막대 + 탭마다 화면 (숨긴 탭도 마운트된 채) */}
              {/* UI 모드: 펼치면 프리뷰 위 오른쪽(좁으면 아래), 폭·높이는 핸들로 바꿔 보기 설정에 저장. 접으면 마운트한 채 숨김 (대화 프로세스는 그대로) */}
              <div
                data-component="ChatTabs"
                data-overlay={uiMode ? overlayDock : undefined}
                data-see-through={(uiMode && overlaySeeThrough) || undefined}
                hidden={uiMode && !overlayOpen}
                style={
                  uiMode
                    ? ({
                        "--overlay-chat-w": `${overlayDrawn.width}px`,
                        "--overlay-chat-h": `${overlayDrawn.height}px`,
                      } as React.CSSProperties)
                    : undefined
                }
                // 자식의 전환 끝은 무시
                onTransitionEnd={(event) => event.target === event.currentTarget && setOverlayAnimate(false)}
                className={cn(
                  "flex min-h-0 min-w-0 flex-1 flex-col",
                  uiMode && "absolute z-20 bg-surface elevation-md",
                  uiMode &&
                    (overlayDock === "right"
                      ? "top-bar-md right-0 bottom-0 w-(--overlay-chat-w) border-l border-separator"
                      : "inset-x-0 bottom-0 h-(--overlay-chat-h) border-t border-separator"),
                  uiMode &&
                    (overlayAnimate
                      ? "transition-all duration-(--duration-slow) ease-standard"
                      : "transition-opacity duration-(--duration-fast)"),
                )}
              >
                {uiMode && overlayOpen && (
                  <OverlayResizeHandle
                    dock={overlayDock}
                    size={overlayDock === "right" ? overlayWidth : overlayHeight}
                    bounds={overlayBounds}
                    paneHeight={overlayPane.height}
                    onPreview={(px) => {
                      setOverlayDrag(px);
                      px !== null && setOverlayAnimate(false);
                    }}
                    onCommit={commitOverlaySize}
                  />
                )}
                {/* 작업 계획 (목업 24): 작업이 대화를 감쌈 — 대화 탭 위, "이 채팅"은 보이는 탭. UI 모드에서는 숨김 (U9) */}
                <div hidden={uiMode} className="contents">
                  <PlanFrame
                    agentClient={agentClient}
                    client={client}
                    checking={checking}
                    onRunChecks={() => void runChecks(null)}
                    pr={shipPr}
                    onRequestPr={openGitPr}
                    onMerge={mergeSheet.available ? mergeSheet.open : undefined}
                    base={reviewBase}
                    unpushed={unpushed}
                    skillNames={reviewSkillNames}
                    onStartReview={() =>
                      chatReady ? beginPlanReview(openReviewPr) : showError("Claude 연결을 기다리는 중입니다.")
                    }
                    root={root}
                    branch={currentBranch}
                    activeChat={chatScopeFor(scope, chatTabs.active)}
                    onError={showError}
                    onOpenStepChat={(step) => planKey && void openPlanChat(scope, planKey, step, "step")}
                  />
                </div>
                {/* 겹친 대화는 머리 한 줄 (V2 C5) */}
                {uiMode && (
                  <OverlayChatHeader
                    sessions={sessions}
                    onCollapse={() => previewDispatch({ type: "overlay", open: false })}
                    panel={sessionsPanelProps}
                    // 대화 높이 − 48, 최대 560 (오른쪽 붙음이면 프리뷰 머리 32px 아래 전부)
                    popoverHeight={Math.min(
                      560,
                      (overlayDock === "right" ? overlayPane.height - 32 : overlayHeight) - 48,
                    )}
                  />
                )}
                {/* 탭 막대는 UI 모드에서도 마운트 (쉬는 대화 닫기 이벤트·리소스 안내 상태 유지) */}
                <div hidden={uiMode} className="contents">
                  <ChatTabStrip />
                </div>
                {chatTabs.ids.map((id) => (
                  <ChatTabView
                    key={id}
                    chat={chatScopeFor(scope, id)}
                    visible={id === chatTabs.active}
                    {...chatTabShared}
                    resumeOnOpen={id === scope.id ? resumeOnWake : null}
                  />
                ))}
              </div>
            </div>
          </>
        }
        review={
          <EditorArea
            client={client}
            root={root}
            onCompareConflict={(path) => void editor.compareConflict(path)}
            onStageDiff={stageDiff}
            usageView={<UsageDashboard client={agentClient} workspace={client} root={root} />}
            onRestartTs={() => void diagnostics.restart()}
            onShowTsLog={() => setTsLogOpen(true)}
            onSave={editor.save}
            onOpenFile={(path) => void editor.openFile(path)}
            onTextChange={diagnostics.changeText}
            onQuickOpen={() => setPaletteInput("@")}
          />
        }
        bottom={
          <BottomPanel
            terminal={
              pty.status === "connected" ? (
                <TerminalPanel client={pty.client} cwd={root} onError={showError} />
              ) : (
                <Placeholder title={<LoadingText>터미널 연결 중…</LoadingText>} />
              )
            }
            problems={<ProblemsTab onOpen={openProblem} onRestart={() => void diagnostics.restart()} />}
            jobs={
              <JobsTab
                onStop={(taskId) => void activeChat()?.stopJob(taskId)}
                loadOutput={async (taskId) => (await activeChat()?.jobOutput(taskId)) ?? null}
              />
            }
          />
        }
        status={
          <WorkspaceStatusBar
            client={client}
            start={[
              { id: "usage", content: <UsageStatusItem thresholds={usageThresholds} /> },
              { id: "context", content: <ContextCostItem /> },
              { id: "tabFocus", content: <TabFocusStatusItem /> },
              // 연결이 끊긴 Host만 경고로 (정상일 때는 표시하지 않음), 멈춘 Host는 다시 시작 버튼
              ...pings
                .filter(
                  ({ host, status }) =>
                    !status.startsWith("pid") && status !== HOST_IDLE_LABEL && !stoppedHosts.has(host),
                )
                .map(({ host, status }) => {
                  // "agent: TIMEOUT" 대신 "Claude 연결 · 응답 없음" (원래 코드는 툴팁)
                  const issue = hostIssueText(host, status);
                  return { id: host, content: issue.text, title: issue.title, tone: "warning" as const };
                }),
              ...[...stoppedHosts].map((host) => ({
                id: `stopped-${host}`,
                tone: "danger" as const,
                content: (
                  <button type="button" className="hover:underline" onClick={() => void restartHost(host, scope.id)}>
                    {HOST_LABEL[host]} 멈춤 · 다시 시작
                  </button>
                ),
              })),
              // 파일 감시가 제한(폴링)될 때만: 정상이면 항목·구분선 없음
              ...(watcherStatus?.mode === "polling"
                ? [
                    {
                      id: "watcher",
                      tone: "warning" as const,
                      content: <WatcherStatusItem status={watcherStatus} onRestart={restartWatcher} />,
                    },
                  ]
                : []),
              {
                id: "ts",
                content: (
                  <TsStatusItem
                    onRestart={() => void diagnostics.restart()}
                    onShowProblems={showProblems}
                    onShowLog={() => setTsLogOpen(true)}
                  />
                ),
              },
            ]}
            end={[
              {
                id: "jobs",
                content: (
                  <JobsStatusItem onShow={() => layoutDispatch({ type: "bottomTab", tab: "jobs", reveal: true })} />
                ),
              },
              // 앱 전체 대화·메모리 (대화 탭마다 Claude 프로세스)
              { id: "resources", content: <ResourceStatusItem /> },
              { id: "mcp", content: <McpStatusItem onReconnect={reconnectMcp} /> },
              { id: "cli", content: <CliStatusItem info={preflight.info} /> },
            ]}
          />
        }
      />
      {paletteInput !== null && (
        <CommandPalette
          initialInput={paletteInput}
          onClose={() => setPaletteInput(null)}
          searchFiles={searchFiles}
          sessions={sessions}
          // ⌘P로 연 파일은 바로 편집하도록 편집기에 포커스 (VS Code 관례)
          // ":12"로 고른 줄은 열기 전에 요청해 두면 편집기가 뜰 때 그 줄로 (문제 위치 이동과 같은 방식)
          onOpenFile={(path, line) => {
            line !== null && editorDispatch({ type: "reveal", path: path as ProjectPath, line, column: 1 });
            void editor.openFile(path as ProjectPath).then(() =>
              useEditorStore
                .of(scope)
                .getState()
                .dispatch({ type: "focus", path: path as ProjectPath }),
            );
          }}
          onResume={resumeHere}
          onRunCommand={(command) => void window.ade.invoke("menu.run", { command })}
        />
      )}
    </>
  ) : null;
};

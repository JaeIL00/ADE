import { requestComposerFocus } from "../stores/composer-focus.mts";
import { TabFocusAnnouncer, TabFocusStatusItem } from "../features/editor/TabFocusStatusItem.tsx";
import { billingModeOf } from "#shared/domain/cli.mts";
import { setBillingMode } from "../stores/billing.mts";
import { useBranchActions } from "../features/git/use-branch-actions.mts";
import { useQueryClient } from "@tanstack/react-query";
import { failureMessage } from "../lib/error-text.mts";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PermissionRulesSheet } from "../features/permissions/PermissionRulesSheet.tsx";
import { useUsageTabStore } from "../stores/usage-tab.mts";
import { type GitCommand, requestGitCommand } from "../stores/git-command.mts";
import type { ShortcutId } from "#shared/shortcuts.mts";
import { type AppCommand, withAppCommands } from "#shared/domain/skill.mts";
import { AppShell } from "../components/layout/AppShell.tsx";
import { errorToast, useToast } from "../components/ui/Toast.tsx";
import { AlertDialog } from "../components/ui/AlertDialog.tsx";
import type { PtyCommands, PtyEvent } from "#shared/ipc/pty.contract.mts";
import { BottomPanel } from "../features/bottom-panel/BottomPanel.tsx";
import { TerminalPanel } from "../features/terminal/TerminalPanel.tsx";
import { EditorArea } from "../features/editor/EditorArea.tsx";
import { useEditorController } from "../features/editor/use-editor-controller.mts";
import { ExplorerPanel } from "../features/explorer/ExplorerPanel.tsx";
import { GitPanel } from "../features/git/GitPanel.tsx";
import { SearchPanel } from "../features/search/SearchPanel.tsx";
import { buildConflictRequest } from "#shared/domain/conflict-request.mts";
import { buildPrRequest } from "#shared/domain/pr-request.mts";
import { UsageStatusItem } from "../features/usage/UsageStatusItem.tsx";
import { McpStatusItem } from "../features/statusbar/McpStatusItem.tsx";
import { CliStatusItem } from "../features/statusbar/CliStatusItem.tsx";
import { WatcherStatusItem } from "../features/statusbar/WatcherStatusItem.tsx";
import { ContextCostItem } from "../features/usage/ContextCost.tsx";
import { useNotifications } from "../features/notify/use-notifications.mts";
import { SessionsPanel } from "../features/sessions/SessionsPanel.tsx";
import { OverviewPanel } from "../features/overview/OverviewPanel.tsx";
import { DropZone } from "../features/composer/DropOverlay.tsx";
import { useAttachments } from "../features/composer/use-attachments.mts";
import { useActiveFile } from "../features/composer/use-active-file.mts";
import { type AttachmentActions, AttachmentActionsContext } from "../features/composer/attachment-actions.mts";
import { useOpenBridge } from "../stores/open-bridge.mts";
import { useSelectionBridge } from "../stores/selection-bridge.mts";
import { withActiveFile } from "#shared/domain/attachment.mts";
import { projectPathOf } from "#shared/domain/html-preview.mts";
import { invokeMain } from "../features/explorer/use-path-actions.mts";
import { useSkills } from "../queries/skills.mts";
import { useSessions, useUpdateSessionMeta } from "../queries/sessions.mts";
import { ArchivedSessionBar } from "../features/sessions/ArchivedSessionBar.tsx";
import { useTurnChangeRecorder } from "../features/chat/other-changes.mts";
import { CommandPalette } from "../features/palette/CommandPalette.tsx";
import { JobsStatusItem, JobsTab } from "../features/bottom-panel/JobsTab.tsx";
import { type TurnActions, TurnActionsContext } from "../features/chat/turn-actions.mts";
import { ExternalUpdateBanner } from "../features/chat/ExternalUpdateBanner.tsx";
import { BranchMismatchBanner } from "../features/chat/BranchMismatchBanner.tsx";
import { UsageDashboard } from "../features/usage/UsageDashboard.tsx";
import { useClaudeEditClock } from "../features/diagnostics/stale-diagnostics.mts";
import { ChatHeader } from "../features/chat/ChatHeader.tsx";
import { ChatPanel } from "../features/chat/ChatPanel.tsx";
import { useChatController } from "../features/chat/use-chat-controller.mts";
import { Composer } from "../features/composer/Composer.tsx";
import { PreflightNotice, usePreflight } from "../features/start/Preflight.tsx";
import { PREFLIGHT_COMMAND, composerBlockedText } from "../features/start/preflight-model.mts";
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
import { queryKeys } from "../queries/workspace-events.mts";
import { requestCommitFocus } from "../stores/commit-focus.mts";
import { useChatStore } from "../stores/chat.mts";
import { projectNameOf } from "../features/start/start-model.mts";
import { useHostClient } from "../ipc/use-host-client.mts";
import { hasAdeBridge } from "../lib/runtime.mts";
import type { ProjectSwitcherProps } from "../features/titlebar/ProjectSwitcher.tsx";
import {
  type WorkspaceClient,
  useGitStatus,
  useWatcherRestart,
  useWatcherStatus,
  useWorkspaceEvents,
} from "../queries/fs.mts";
import { changedFileCount } from "../features/git/git-model.mts";
import { useLayoutSync } from "../stores/use-layout-sync.mts";
import { hostIssueText, useHostPing } from "../useHostPing.mts";
import { WorkspaceStatusBar } from "./WorkspaceStatusBar.tsx";
import { HOST_LABEL, restartHost, useHostRecoveryStore } from "../features/statusbar/host-recovery.mts";
import {
  useClaudeChangeReview,
  useCommitMessageGenerator,
  usePaletteShortcuts,
  useCloseGuardSync,
  useViewStateSync,
  usePrUrlRefresh,
  useUsageThresholdAlerts,
} from "./workspace-hooks.mts";

// 패널 자리 표시 (연결 전 등)
const Placeholder: React.FC<{ readonly title: string }> = ({ title }) => (
  <div className="flex flex-1 items-center justify-center text-callout text-fg-tertiary">{title}</div>
);

// 열린 프로젝트 화면: 레이아웃 복원이 끝난 뒤 셸을 그림 (defaultLayout 적용)
// 팔레트 Git 명령 → Git 패널이 실행할 동작 (KX·KY)
const PALETTE_GIT_COMMANDS: Readonly<Partial<Record<ShortcutId, GitCommand>>> = {
  "git.push": "push",
  "git.pull": "pull",
  "git.stageAll": "stageAll",
  "git.pullRequest": "pr",
};

// 로그인 터미널: claude를 입력만 해 두고 실행은 사용자가 ⏎ (사전 점검·턴 실패 안내·설정 창 공용, 목업 12-03b)
const openLoginTerminal = (): void => {
  PREFLIGHT_COMMAND.loggedOut && useTerminalStore.getState().queueInput(PREFLIGHT_COMMAND.loggedOut);
  useLayoutStore.getState().dispatch({ type: "bottomTab", tab: "terminal", reveal: true });
};

export const Workspace: React.FC<{
  readonly root: string;
  readonly bridged: boolean;
  readonly client: WorkspaceClient;
  readonly switcher: ProjectSwitcherProps;
}> = ({ root, bridged, client, switcher }) => {
  const restored = useLayoutSync(root, bridged);
  useWorkspaceEvents(client);
  const toast = useToast();
  const showError = useCallback((message: string) => void toast.add(errorToast(message)), [toast]);
  // 연속 크래시로 재시작을 멈춘 Host: 상태 바에서 다시 시작 (알림은 앱 수준 HostStoppedToasts)
  const stoppedHosts = useHostRecoveryStore((state) => state.stopped);
  const editor = useEditorController(client, showError);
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
  // 타이틀 바·Git 패널 머리의 브랜치 메뉴 (GT-09)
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
                onClick: () => useLayoutStore.getState().dispatch({ type: "bottomTab", tab: "problems", reveal: true }),
              },
            }
          : {}),
      }),
    [toast],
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
  const pty = useHostClient<PtyCommands, PtyEvent>("pty");
  // 터미널 프로세스(pty Host)가 죽으면 열린 탭의 셸도 끝남 — 다시 연결된 Host엔 그 셸이 없어 탭이 입력을 받지 않던 것 (MQ)
  useEffect(
    () =>
      hasAdeBridge()
        ? window.ade.onMainEvent(
            (event) => event.type === "host.crashed" && event.host === "pty" && useTerminalStore.getState().hostLost(),
          )
        : undefined,
    [],
  );
  const agent = useHostClient<AgentCommands, AgentEvent>("agent");
  // Workspace Host는 이 화면이 뜰 때 이미 연결돼 있음 (끊기면 앱 수준에서 다시 열어 새로 마운트)
  const workspaceConnection = useMemo(() => ({ status: "connected" as const, client }), [client]);
  const pings = useHostPing({ agent, pty, workspace: workspaceConnection });
  const chat = useChatController(agent.status === "connected" ? agent.client : null, root, showError);
  const preflight = usePreflight();
  // 비용 표시를 로그인 방식(구독·API 키)에 맞춤
  const billing = billingModeOf(preflight.info);
  useEffect(() => setBillingMode(billing), [billing]);
  const attach = useAttachments(root, showError);
  // 탐색기 파일을 대화에 첨부 (FM-07: 우클릭 "채팅에 첨부"·⇧⌘L·끌어 놓기) → 입력창으로 포커스
  const attachProjectFile = useCallback(
    (path: ProjectPath) => {
      void attach.addPaths([`${root}/${path}`]);
      requestComposerFocus();
    },
    [attach, root],
  );
  // 터미널 출력 링크 등이 파일을 그 줄로 열 수 있게 (줄이 없으면 그냥 열기)
  useEffect(() => {
    useOpenBridge.setState({
      root,
      openAt: (path, line, column) =>
        line === null ? void openFileInEditor(path) : openProblem(path, line, column ?? 1),
    });
    return () => useOpenBridge.setState({ root: null, openAt: null });
  }, [root, openFileInEditor, openProblem]);
  const activeFile = useActiveFile();
  // 에디터 선택 영역 → 입력창 첨부 (우클릭 메뉴·⌘L)
  const addSelection = attach.addSelection;
  const addAttachment = attach.addAttachment;
  useEffect(() => {
    useSelectionBridge.setState({ onAdd: addSelection, onAttach: addAttachment, onAttachFile: attachProjectFile });
    return () => useSelectionBridge.setState({ onAdd: null, onAttach: null, onAttachFile: null });
  }, [addSelection, addAttachment, attachProjectFile]);
  const skills = useSkills(agent.status === "connected" ? agent.client : null, root);
  // 앱 명령을 더한 팔레트 목록 (/permissions·/clear·/resume)
  const appSkills = useMemo(() => withAppCommands(skills), [skills]);
  // @ 파일 멘션 검색 (UX 4): 실패하면 빈 목록
  const searchFiles = useCallback(
    async (query: string, limit: number): Promise<readonly string[]> => {
      const result = await client.request("fs.search", { query, limit });
      return result.ok ? result.value : [];
    },
    [client],
  );
  const chatReady = agent.status === "connected" && preflight.state === "ok";
  const {
    rewind: rewindChat,
    editAndResend,
    sendToBackground,
    clearSessionRules,
    send: sendChat,
    newChat,
    changeConfig: changeChatConfig,
    jobOutput,
  } = chat;
  const agentClient = agent.status === "connected" ? agent.client : null;
  // 커맨드 팔레트 (UX 5B): 처음 입력값, 닫혀 있으면 null. ⌘K 전체, ⌘P 파일만
  const [paletteInput, setPaletteInput] = useState<string | null>(null);
  // 권한 규칙 시트 (목업 14-12): 권한 모드 메뉴 "권한 규칙 관리…"
  const [rulesOpen, setRulesOpen] = useState(false);
  // 팔레트 전용 명령 (⌘K): 메뉴·단축키 없이 이름으로 찾는 화면 — TS 서버 재시작(목업 02-14) · 권한 규칙 · 사용량 대시보드
  useEffect(
    () =>
      bridged
        ? window.ade.onMainEvent((event) => {
            const command = event.type === "menu.command" ? event.command : null;
            command === "ts.restart" && void restartTs();
            command === "claude.loginTerminal" && openLoginTerminal();
            command === "chat.permissionRules" && setRulesOpen(true);
            command === "usage.dashboard" && useUsageTabStore.getState().show();
            command === "usage.dashboard" && useLayoutStore.getState().dispatch({ type: "fileOpened" });
            // Git 동작: Git 패널을 열고(이미 보이면 그대로 — activity는 다시 누르면 닫힘) 패널이 버튼과 같은 길로 실행
            const git = command ? (PALETTE_GIT_COMMANDS[command] ?? null) : null;
            const layout = useLayoutStore.getState();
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
    [bridged, restartTs],
  );
  // 앱 명령: CLI에서 익숙한 명령을 앱 화면으로 (권한 규칙 시트 · 새 대화 · 대화 목록)
  const runAppCommand = useCallback(
    (command: AppCommand): void => {
      const run: Readonly<Record<AppCommand, () => void>> = {
        permissions: () => setRulesOpen(true),
        clear: () => void chat.newChat(),
        resume: () => useLayoutStore.getState().dispatch({ type: "activity", activity: "sessions" }),
      };
      run[command]();
    },
    [chat],
  );
  const sessions = useSessions(agentClient, root).data ?? [];
  // MCP 서버 다시 연결 (목업 14-13): 실패하면 무엇이 왜 안 됐는지 문장 (바뀐 상태는 session.mcp 이벤트로)
  const reconnectMcp = useCallback(
    async (name: string): Promise<string | null> => {
      const result = agentClient ? await agentClient.request("chat.mcpReconnect", { name }) : null;
      return result === null ? "Claude에 연결되어 있지 않습니다." : result.ok ? null : result.error.message;
    },
    [agentClient],
  );
  // 턴 동안 바뀐 파일을 턴별로 (변경 요약의 "그 밖에 명령 등으로 바뀐 파일", 목업 14-03)
  useTurnChangeRecorder(client);
  // 대화 헤더 제목: 대화 목록의 제목(이름 변경 반영), 아직 목록에 없으면 헤더가 첫 프롬프트로 대신함
  // 목록에서 연 대화는 첫 메시지 전까지 세션이 없으므로 이어갈 세션 id로 (목록의 현재 표시와 같은 기준)
  // 불러오는 중이면 고른 대화가 곧 현재 대화 (목록 선택이 기록을 기다리지 않고 바로 옮겨 감, 목업 10-08)
  const chatSessionId = useChatStore(
    (state) => state.loadingSession ?? state.session?.id ?? state.resumed?.sessionId ?? null,
  );
  // Claude 응답 중 (브랜치 전환 전 확인)
  const chatRunning = useChatStore((state) => state.running);
  const chatTitle = sessions.find((item) => item.sessionId === chatSessionId)?.title ?? null;
  // 보관한 대화를 열었으면 읽기 전용 (목업 10-06b): 입력창 자리에 [보관 해제하고 이어가기]
  const chatArchived = sessions.some((item) => item.sessionId === chatSessionId && item.archived);
  const updateSessionMeta = useUpdateSessionMeta(root, showError);
  const unarchiveChat = (): void => {
    chatSessionId &&
      void updateSessionMeta(chatSessionId, { archived: false }).then((done) => done && requestComposerFocus());
  };
  usePaletteShortcuts(bridged, setPaletteInput);
  useCloseGuardSync(bridged);
  useViewStateSync(bridged);
  usePrUrlRefresh(agentClient);
  // 확인 전(undefined)에는 저장소로 봄: 열자마자 버튼이 사라졌다 나타나지 않게
  const repo = useGitStatus(client).data !== null;
  // 저장소가 아니면 인덱스가 비어 diff가 "파일 전체 추가"로 보임: 파일 자체를 엶
  const reviewChange = useCallback(
    // 자동 열기라 실패해도 오류 토스트 없음 (사용자가 요청한 동작이 아님)
    (path: ProjectPath, staged: boolean) => (repo ? openDiff(path, staged, true, true) : openFileInEditor(path, true)),
    [repo, openDiff, openFileInEditor],
  );
  useClaudeChangeReview(agentClient, root, reviewChange);
  const usageSettings = useUsageThresholdAlerts(toast);
  const usageThresholds = usageSettings.thresholds;
  const usageSuggestSwitch = usageSettings.suggestSwitch;
  useNotifications(root);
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
      result.ok && useEditorStore.getState().dispatch({ type: "close", key });
    },
    [client, showError, queryClient, openDiff],
  );
  // 턴 변경 요약 카드 동작 (M4-06)
  const turnActions = useMemo(
    (): TurnActions => ({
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
        const { activity: current, collapsed, dispatch } = useLayoutStore.getState();
        (current !== "git" || collapsed.side) && dispatch({ type: "activity", activity: "git" });
        requestCommitFocus();
      },
      rewind: rewindChat,
      editAndResend,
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
      sendToBackground: (toolUseId) => void sendToBackground(toolUseId),
      clearSessionRules: () => void clearSessionRules(),
      openPermissionRules: () => setRulesOpen(true),
      sendMessage: (text) => void sendChat(text, []),
      usageThresholds,
      usageSuggestSwitch,
      changeConfig: (patch) => void changeChatConfig(patch),
      newChat: () => void newChat(),
      showJobs: () => useLayoutStore.getState().dispatch({ type: "bottomTab", tab: "jobs", reveal: true }),
      jobOutput,
      openLoginTerminal,
      restartTs: () => void restartTs(),
      runInTerminal: (command, sourceId) => {
        useTerminalStore
          .getState()
          .requestRun({ label: runLabelOf(command), command, ...(sourceId ? { sourceId } : {}) });
        useLayoutStore.getState().dispatch({ type: "bottomTab", tab: "terminal", reveal: true });
      },
      openAt: (path, line) => (line === null ? openFile(path) : openProblem(path, line, 1)),
    }),
    [
      repo,
      client,
      queryClient,
      root,
      openDiff,
      openFile,
      showError,
      rewindChat,
      editAndResend,
      sendToBackground,
      clearSessionRules,
      sendChat,
      newChat,
      usageThresholds,
      usageSuggestSwitch,
      changeChatConfig,
      openProblem,
      restartTs,
      jobOutput,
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
  return restored ? (
    <>
      <TabFocusAnnouncer />
      <AppShell
        projectName={name}
        switcher={switcher}
        onOpenPalette={() => setPaletteInput("")}
        branch={gitStatus?.branch}
        branchMenu={{ actions: branchActions, busy: chatRunning }}
        onOpenSettings={() => hasAdeBridge() && void window.ade.invoke("settings.open", {})}
        activityBadges={{ git: gitChanges }}
        side={
          activity === "sessions" ? (
            <SessionsPanel
              client={agent.status === "connected" ? agent.client : null}
              cwd={root}
              currentBranch={gitStatus?.branch.head ?? null}
              onResume={(sessionId) => void chat.resume(sessionId)}
              onNewChat={() => void chat.newChat()}
              onError={showError}
              onNotify={notify}
              onArchived={(title, undo) =>
                void toast.add({
                  title: "대화를 보관함",
                  type: "success",
                  description: title,
                  actionProps: { children: "되돌리기", onClick: undo },
                })
              }
            />
          ) : activity === "overview" ? (
            <OverviewPanel
              root={root}
              loadContext={chat.contextUsage}
              onOpenFile={openFile}
              onOpenInBrowser={turnActions.openInBrowser}
              onStopJob={(taskId) => void chat.stopJob(taskId)}
              onShowJobs={() => layoutDispatch({ type: "bottomTab", tab: "jobs", reveal: true })}
            />
          ) : activity === "search" ? (
            <SearchPanel client={client} root={root} showError={showError} notify={notify} onOpenMatch={openProblem} />
          ) : activity === "git" ? (
            <GitPanel
              client={client}
              onOpenDiff={(path, staged) => void editor.openDiff(path, staged)}
              onOpenCommitDiff={(path, hash, shortHash) => void editor.openCommitDiff(path, hash, shortHash)}
              onOpenFile={(path) => void editor.openFile(path)}
              // 충돌 해결은 새 대화로 (M4-10의 PR 요청과 달리 지금 대화와 섞지 않음)
              onResolveConflicts={
                chatReady
                  ? async (paths) => {
                      // 지금 대화를 멈추지 않기로 하면 요청도 보내지 않음 (지금 대화에 섞이지 않게)
                      (await chat.newChat()) && (await chat.send(buildConflictRequest(paths)));
                    }
                  : undefined
              }
              // 커밋만 했으면 다음 할 일(푸시)을 토스트에서 바로 (목업 08-07)
              onCommitted={(hash, pushed, push) =>
                void toast.add({
                  title: pushed ? `커밋하고 푸시함 · ${hash}` : `커밋함 · ${hash}`,
                  type: "success",
                  ...(push ? { actionProps: { children: "푸시", onClick: push } } : {}),
                })
              }
              // 어디로 갔는지 + PR이 없으면 다음 할 일 바로가기 (목업 08-09 "푸시함 · origin/feat/login-form" [PR 만들기])
              onPushed={({ target, canCreatePr }) =>
                void toast.add({
                  title: target ? `푸시함 · ${target}` : "푸시함",
                  type: "success",
                  ...(canCreatePr
                    ? {
                        actionProps: {
                          children: "PR 만들기",
                          // 팔레트 "PR 만들기·수정"과 같은 길: Git 패널을 열고 조회가 끝난 뒤 시트
                          onClick: () => {
                            const layout = useLayoutStore.getState();
                            (layout.activity !== "git" || layout.collapsed.side) &&
                              layout.dispatch({ type: "activity", activity: "git" });
                            requestGitCommand("pr");
                          },
                        },
                      }
                    : {}),
                })
              }
              // 받은 게 없으면 할 일이 없었다는 설명이라 아이콘 없이
              onPulled={(updated) =>
                void toast.add(
                  updated ? { title: "원격 변경을 받음", type: "success" } : { title: "이미 최신 상태입니다" },
                )
              }
              onGenerateMessage={generateCommitMessage}
              onRequestPr={async (ctx) => {
                await chat.send(buildPrRequest(ctx));
                return true;
              }}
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
                useLayoutStore.getState().dispatch({ type: "bottomTab", tab: "terminal", reveal: true });
              }}
              showError={showError}
              notify={notify}
            />
          )
        }
        chat={
          <TurnActionsContext value={turnActions}>
            <AttachmentActionsContext value={attachmentActions}>
              <PermissionRulesSheet
                client={client}
                open={rulesOpen}
                onOpenChange={setRulesOpen}
                onClearSession={turnActions.clearSessionRules}
              />
              <DropZone
                onFiles={(files) => void attach.addFiles(files)}
                onProjectItems={(items) => items.forEach((item) => attachProjectFile(item.path as ProjectPath))}
                disabled={!chatReady}
              >
                <ChatPanel
                  archived={chatArchived}
                  header={
                    <>
                      <ChatHeader
                        title={chatTitle}
                        onNewChat={chatReady ? () => void chat.newChat() : undefined}
                        onShowSessions={() =>
                          useLayoutStore.getState().dispatch({ type: "activity", activity: "sessions" })
                        }
                      />
                      <ExternalUpdateBanner onReload={(sessionId) => void chat.resume(sessionId)} />
                      <BranchMismatchBanner
                        startBranch={sessions.find((item) => item.sessionId === chatSessionId)?.branch}
                        currentBranch={gitStatus?.branch?.head ?? null}
                      />
                    </>
                  }
                  onDecide={(requestId, decision) => void chat.respond(requestId, decision)}
                  onAnswer={(requestId, answer) => void chat.answer(requestId, answer)}
                  history={chat.history}
                  branchOps={branchActions}
                  {...(preflight.state === "ok"
                    ? {}
                    : {
                        preflight: (
                          <PreflightNotice
                            state={preflight.state}
                            onRecheck={preflight.recheck}
                            searched={preflight.info?.searched ?? []}
                            onOpenTerminal={(command) => {
                              command && useTerminalStore.getState().queueInput(command);
                              layoutDispatch({ type: "bottomTab", tab: "terminal", reveal: true });
                            }}
                          />
                        ),
                      })}
                  composer={
                    chatArchived ? (
                      <ArchivedSessionBar onUnarchive={unarchiveChat} />
                    ) : (
                      <Composer
                        onSend={(text) => {
                          void chat.send(
                            text,
                            withActiveFile(text, attach.attachments, activeFile.attached, activeFile.kind),
                          );
                          attach.clear();
                        }}
                        attachments={attach.attachments}
                        activeFile={activeFile.file}
                        onToggleActiveFile={activeFile.toggle}
                        onAttachFiles={(files) => void attach.addFiles(files)}
                        onPickFiles={() => void attach.pick()}
                        onRemoveAttachment={attach.remove}
                        onAttachText={attach.addPasted}
                        skills={appSkills}
                        onAppCommand={runAppCommand}
                        // # 메모리 (목업 14-11): CLAUDE.md에 한 줄, 프로젝트 파일이면 [열기]로 편집기에
                        checkMemoryTracked={async () => {
                          const result = await client.request("memory.info", {});
                          return result.ok && result.value.tracked;
                        }}
                        onSaveMemory={async (scope, text) => {
                          const result = await client.request("memory.append", { scope, text });
                          result.ok
                            ? void toast.add({
                                title: "메모리에 추가함",
                                type: "success",
                                description: result.value.path,
                                ...(result.value.projectPath
                                  ? {
                                      actionProps: {
                                        children: "열기",
                                        onClick: () => void openFile(result.value.projectPath as ProjectPath),
                                      },
                                    }
                                  : {}),
                              })
                            : showError(failureMessage("메모리에 추가하지 못했습니다.", result.error));
                          return result.ok;
                        }}
                        searchFiles={searchFiles}
                        onInterrupt={(trigger) => {
                          useChatStore.getState().dispatch({ type: "local.interruptRequested", trigger });
                          void chat.interrupt();
                        }}
                        onConfigChange={(patch) => void chat.changeConfig(patch)}
                        disabled={!chatReady}
                        disabledText={composerBlockedText(agent.status === "connected", preflight.state)}
                      />
                    )
                  }
                />
              </DropZone>
            </AttachmentActionsContext>
          </TurnActionsContext>
        }
        review={
          <EditorArea
            client={client}
            root={root}
            onCompareConflict={(path) => void editor.compareConflict(path)}
            onStageDiff={stageDiff}
            usageView={<UsageDashboard client={agentClient} />}
            onRestartTs={() => void diagnostics.restart()}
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
                <Placeholder title="터미널 연결 중…" />
              )
            }
            problems={<ProblemsTab onOpen={openProblem} onRestart={() => void diagnostics.restart()} />}
            jobs={<JobsTab onStop={(taskId) => void chat.stopJob(taskId)} loadOutput={chat.jobOutput} />}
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
                .filter(({ host, status }) => !status.startsWith("pid") && !stoppedHosts.has(host))
                .map(({ host, status }) => {
                  // "agent: TIMEOUT" 대신 "Claude 연결 · 응답 없음" (원래 코드는 툴팁)
                  const issue = hostIssueText(host, status);
                  return { id: host, content: issue.text, title: issue.title, tone: "warning" as const };
                }),
              ...[...stoppedHosts].map((host) => ({
                id: `stopped-${host}`,
                tone: "danger" as const,
                content: (
                  <button type="button" className="hover:underline" onClick={() => void restartHost(host)}>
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
                content: <TsStatusItem onRestart={() => void diagnostics.restart()} onShowProblems={showProblems} />,
              },
            ]}
            end={[
              {
                id: "jobs",
                content: (
                  <JobsStatusItem onShow={() => layoutDispatch({ type: "bottomTab", tab: "jobs", reveal: true })} />
                ),
              },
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
            void editor
              .openFile(path as ProjectPath)
              .then(() => useEditorStore.getState().dispatch({ type: "focus", path: path as ProjectPath }));
          }}
          onResume={(sessionId) => void chat.resume(sessionId)}
          onRunCommand={(command) => void window.ade.invoke("menu.run", { command })}
        />
      )}
      {/* 대화 전환 확인: 응답 중·승인 대기·대기 메시지를 조용히 멈추지 않음, 기본 포커스는 취소 */}
      <AlertDialog
        open={chat.switchPrompt !== null}
        onOpenChange={(open) => open || chat.cancelSwitch()}
        title={chat.switchPrompt?.title ?? ""}
        description={chat.switchPrompt?.description ?? ""}
        confirmLabel={chat.switchPrompt?.confirm ?? ""}
        onConfirm={chat.confirmSwitch}
        defaultFocus="cancel"
      />
    </>
  ) : null;
};

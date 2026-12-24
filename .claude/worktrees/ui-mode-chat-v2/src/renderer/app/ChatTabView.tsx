import { useCallback, useEffect, useId, useMemo, useRef } from "react";
import { uiTargetsOf, withActiveFile } from "#shared/domain/attachment.mts";
import type { AgentEvent } from "#shared/domain/agent.mts";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { isExtraChat } from "#shared/domain/chat-tabs.mts";
import type { SessionListItem } from "#shared/domain/session.mts";
import type { AppCommand, SkillEntry } from "#shared/domain/skill.mts";
import type { AgentCommands } from "#shared/ipc/agent.contract.mts";
import { AlertDialog } from "../components/ui/AlertDialog.tsx";
import { useToast } from "../components/ui/Toast.tsx";
import { BranchMismatchBanner } from "../features/chat/BranchMismatchBanner.tsx";
import { ChatHeader } from "../features/chat/ChatHeader.tsx";
import { ChatPanel } from "../features/chat/ChatPanel.tsx";
import { ExternalUpdateBanner } from "../features/chat/ExternalUpdateBanner.tsx";
import { ReviewFlowBar } from "../features/chat/ReviewFlowBar.tsx";
import { PrFlowBand } from "../features/chat/PrFlowBand.tsx";
import { ShipStatusBridge } from "../features/chat/ShipStatusBridge.tsx";
import { SkillFlowBand } from "../features/skill-flow/SkillFlowBand.tsx";
import { useTurnChangeRecorder } from "../features/chat/other-changes.mts";
import { type TurnActions, TurnActionsContext } from "../features/chat/turn-actions.mts";
import { useChatController } from "../features/chat/use-chat-controller.mts";
import { Composer } from "../features/composer/Composer.tsx";
import { DropZone } from "../features/composer/DropOverlay.tsx";
import { type AttachmentActions, AttachmentActionsContext } from "../features/composer/attachment-actions.mts";
import { useActiveFile } from "../features/composer/use-active-file.mts";
import { useAttachments } from "../features/composer/use-attachments.mts";
import type { BranchActions } from "../features/git/use-branch-actions.mts";
import { useNotifications } from "../features/notify/use-notifications.mts";
import { OverviewPanel } from "../features/overview/OverviewPanel.tsx";
import { PermissionRulesSheet } from "../features/permissions/PermissionRulesSheet.tsx";
import { ArchivedSessionBar } from "../features/sessions/ArchivedSessionBar.tsx";
import { PreflightNotice, type usePreflight } from "../features/start/Preflight.tsx";
import { composerBlockedText } from "../features/start/preflight-model.mts";
import { QueueNotice } from "../features/workspaces/QueueNotice.tsx";
import { SetupBanner } from "../features/workspaces/SetupBanner.tsx";
import { openNewWorkspaceSheet } from "../features/workspaces/use-workspaces.mts";
import { useTurnGate } from "../features/workspaces/use-turn-gate.mts";
import { requestArchive } from "../features/workspaces/workspace-actions.mts";
import type { WorkspaceInfo } from "#shared/domain/workspace.mts";
import { type HostConnection, useHostClient } from "../ipc/use-host-client.mts";
import { scopedClient } from "../ipc/host-client.mts";
import { failureMessage } from "../lib/error-text.mts";
import { useUpdateSessionMeta } from "../queries/sessions.mts";
import type { WorkspaceClient } from "../queries/fs.mts";
import { useChatActions, useChatCommands } from "../stores/chat-actions.mts";
import { useChatStore } from "../stores/chat.mts";
import { sessionIdOf } from "../features/chat-tabs/chat-tabs.mts";
import { useComposerDraft } from "../stores/composer-draft.mts";
import { RsshLoginCard } from "../features/rssh/RsshLoginCard.tsx";
import { requestComposerFocus } from "../stores/composer-focus.mts";
import { useLayoutStore } from "../stores/layout.mts";
import { ChatScopeContext, type WorkspaceScope, useScope } from "../stores/scope.mts";
import { useSelectionBridge } from "../stores/selection-bridge.mts";
import { useTerminalStore } from "../stores/terminal.mts";
import { useClaudeChangeReview, usePrUrlRefresh } from "./workspace-hooks.mts";
import { usePonytailCommands, usePonytailLedger } from "../features/ponytail/use-ponytail.mts";
import { PlanReviewRecorder } from "../features/plan/PlanReviewRecorder.tsx";
import { attachChat, chatStepOf, isOpenPlan, linkSession, newPlan } from "#shared/domain/plan.mts";
import { planKeyOf, updatePlan, usePlan } from "../stores/plans.mts";
import { AutoRequestBlock } from "../features/chat/AutoRequestBlock.tsx";
import { planBriefView } from "../features/chat/auto-request.mts";
import { PlanStepRecorder } from "../features/plan/PlanStepRecorder.tsx";
import { contextBriefOf } from "../features/plan/plan-view.mts";

type AgentConnection = HostConnection<AgentCommands, AgentEvent>;

// 작업 공간 화면이 대화 탭에 넘기는 것 (파일·Git·편집기·설정은 작업 공간 하나에)
export type ChatTabShared = {
  readonly client: WorkspaceClient;
  readonly root: string;
  // 작업 공간 agent Host 연결 (첫 탭이 같이 씀)
  readonly workspaceAgent: AgentConnection;
  readonly showError: (message: string) => void;
  readonly preflight: ReturnType<typeof usePreflight>;
  readonly skills: readonly SkillEntry[];
  readonly sessions: readonly SessionListItem[];
  readonly searchFiles: (query: string, limit: number) => Promise<readonly string[]>;
  readonly attachmentActions: AttachmentActions;
  readonly branchActions: BranchActions;
  readonly currentBranch: string | null;
  readonly selfWorkspace: WorkspaceInfo | null;
  readonly multiWorkspace: boolean;
  readonly repo: boolean;
  // 턴 변경 카드의 작업 공간 동작 (대화 동작은 탭이 채움)
  readonly turnActions: Omit<TurnActions, ChatTurnActionKey>;
  readonly openFile: (path: ProjectPath) => void;
  // Claude가 바꾼 파일 검토·계획 파일 열기 (자동, 실패해도 조용히)
  readonly reviewChange: (path: ProjectPath, staged: boolean) => Promise<void> | void;
  readonly openPlan: (path: ProjectPath) => Promise<void> | void;
  // 계획 리뷰 시작 (계획이 열려 있을 때 ⌥⌘R·PR 리뷰 요청이 이 길로)
  readonly requestPlanReview: (pr: number | null) => void;
  readonly requestPrReview: (
    start: () => Promise<boolean>,
    send: (text: string) => Promise<void>,
  ) => (pr: { readonly number: number }) => void;
  // 권한 규칙 시트 (작업 공간에 하나, 보이는 탭에 붙음)
  readonly rulesOpen: boolean;
  readonly setRulesOpen: (open: boolean) => void;
  // 분기한 작업 공간: 첫 탭이 복제한 대화를 이어서 엶
  readonly resumeOnOpen: string | null;
};

// 턴 변경 카드 동작 중 대화 탭 것
type ChatTurnActionKey =
  | "rewind"
  | "editAndResend"
  | "sendToBackground"
  | "clearSessionRules"
  | "sendMessage"
  | "changeConfig"
  | "newChat"
  | "jobOutput";

/**
 * 대화 탭 하나의 화면: agent Host 연결·대화 제어·입력창 (숨겨도 마운트된 채라 응답·승인이 이어짐)
 */
const ChatTabBody: React.FC<{ readonly chat: WorkspaceScope; readonly visible: boolean } & ChatTabShared> = ({
  chat: chatScope,
  visible,
  client,
  root,
  workspaceAgent,
  showError,
  preflight,
  skills,
  sessions,
  searchFiles,
  attachmentActions,
  branchActions,
  currentBranch,
  selfWorkspace,
  multiWorkspace,
  repo,
  turnActions: workspaceTurnActions,
  openFile,
  reviewChange,
  openPlan,
  requestPrReview,
  requestPlanReview,
  rulesOpen,
  setRulesOpen,
  resumeOnOpen,
}) => {
  const scope = useScope();
  const toast = useToast();
  const extra = isExtraChat(chatScope.id);
  // 더한 탭은 자기 agent Host, 첫 탭은 작업 공간 연결을 같이 씀 (이벤트는 이 탭 범위에서 처리)
  const own = useHostClient<AgentCommands, AgentEvent>("agent", extra, chatScope);
  const agent = useMemo(
    (): AgentConnection =>
      extra || workspaceAgent.status !== "connected"
        ? extra
          ? own
          : workspaceAgent
        : { status: "connected", client: scopedClient(workspaceAgent.client, chatScope) },
    [extra, own, workspaceAgent, chatScope],
  );
  const agentClient = agent.status === "connected" ? agent.client : null;
  const chat = useChatController(agentClient, root, showError);
  const chatReady = agent.status === "connected" && preflight.state === "ok";
  const attach = useAttachments(root, showError);
  const activeFile = useActiveFile();
  const layoutDispatch = useLayoutStore((state) => state.dispatch);
  // 탐색기 파일을 대화에 첨부 (FM-07: 우클릭 "채팅에 첨부"·⇧⌘L·끌어 놓기) → 입력창으로 포커스
  const attachProjectFile = useCallback(
    (path: ProjectPath) => {
      void attach.addPaths([`${root}/${path}`]);
      requestComposerFocus();
    },
    [attach, root],
  );
  // 그리드 칸에서 이 대화의 승인·질문에 답함
  const chatActionsApi = useChatActions.useApi();
  useEffect(() => {
    chatActionsApi.setState({
      decide: (requestId, decision) => void chat.respond(requestId, decision),
      answer: (requestId, answer) => void chat.answer(requestId, answer),
    });
    return () => chatActionsApi.setState({ decide: null, answer: null });
  }, [chatActionsApi, chat]);
  // 동시 응답 한도 (설계 8.1): 대화 탭마다 차례를 받아 보냄
  const turnGate = useTurnGate(chat.send);
  // 작업 공간 화면(대화 목록·Git 패널·팔레트·작업 탭)이 이 탭에 시키는 일
  const chatCommandsApi = useChatCommands.useApi();
  useEffect(() => {
    // 연결 전엔 null: 새 탭에 요청을 보내는 쪽이 이 값으로 연결을 기다림
    chatCommandsApi.setState({
      commands: agentClient && {
        resume: chat.resume,
        newChat: chat.newChat,
        send: (text, attachments) => turnGate.gatedSend(text, attachments),
        stopJob: chat.stopJob,
        jobOutput: chat.jobOutput,
        reset: chat.reset,
        reconnectMcp: async (name) => {
          const result = agentClient ? await agentClient.request("chat.mcpReconnect", { name }) : null;
          return result === null ? "Claude에 연결되어 있지 않습니다." : result.ok ? null : result.error.message;
        },
      },
    });
    return () => chatCommandsApi.setState({ commands: null });
  }, [chatCommandsApi, chat, turnGate, agentClient]);
  const onRequestPr = useMemo(() => requestPrReview(chat.newChat, (text) => chat.send(text)), [requestPrReview, chat]);
  // 분기한 작업 공간 (설계 6.6): 복제한 대화를 이어서 엶 (한 번)
  const wokeUp = useRef(false);
  useEffect(() => {
    const due = resumeOnOpen !== null && agent.status === "connected" && !wokeUp.current;
    due && (wokeUp.current = true);
    due && resumeOnOpen && void chat.resume(resumeOnOpen);
  }, [resumeOnOpen, agent.status, chat]);
  // 앱 명령: CLI에서 익숙한 명령을 앱 화면으로 (권한 규칙 시트 · 새 대화 · 대화 목록)
  const runAppCommand = useCallback(
    (command: AppCommand): void => {
      const run: Readonly<Record<AppCommand, () => void>> = {
        permissions: () => setRulesOpen(true),
        clear: () => void chat.newChat(),
        resume: () => useLayoutStore.of(scope).getState().dispatch({ type: "activity", activity: "sessions" }),
      };
      run[command]();
    },
    [scope, chat, setRulesOpen],
  );
  // 턴 동안 바뀐 파일·PR 링크·Claude가 바꾼 파일 검토·알림은 이 대화의 이벤트로
  useTurnChangeRecorder(client);
  usePrUrlRefresh(agentClient);
  useClaudeChangeReview(agentClient, root, reviewChange, openPlan);
  useNotifications(root);
  // 대화 헤더 제목: 대화 목록의 제목(이름 변경 반영), 아직 목록에 없으면 헤더가 첫 프롬프트로 대신함
  const chatSessionId = useChatStore(sessionIdOf);
  // 계획이 없는 브랜치에만 [계획 만들기] (분리된 HEAD는 계획 없음)
  const planKey = currentBranch ? planKeyOf(root, currentBranch) : null;
  const plan = usePlan(planKey);
  const createPlan = (goal: string | null): void => {
    const fresh = newPlan(goal ?? "", Date.now());
    // "이 대화를 계획으로": 이 탭을 첫 단계(s1)에 붙여 둠 — [이대로 시작] 때 첫 단계로 다시 맞춤
    const attached = goal === null ? fresh : attachChat(fresh, chatScope.id, "s1");
    planKey &&
      updatePlan(planKey, () =>
        goal !== null && chatSessionId ? linkSession(attached, chatScope.id, chatSessionId) : attached,
      );
  };
  // 계획의 리뷰 채팅 (작성자 ≠ 리뷰어): 입력 대신 이유 한 줄, 고칠 일은 계획표 리뷰 행에서 판정해 다른 채팅으로
  const reviewTab = isOpenPlan(plan) && chatStepOf(plan, { tab: chatScope.id, session: chatSessionId }) === "review";
  // 에디터 선택 영역 → 입력창 첨부 (우클릭 메뉴·⌘L): 보이는 탭이 받음
  const addSelection = attach.addSelection;
  const addAttachment = attach.addAttachment;
  // 대상 옆 입력창의 모은 수 배지·5개 제한 (V2 3.5)
  const uiTargets = uiTargetsOf(attach.attachments).length;
  useEffect(() => {
    visible &&
      useSelectionBridge.of(scope).setState({
        onAdd: addSelection,
        // 리뷰 탭은 컴포저가 없어 붙일 수 없음 (V2 4장)
        onAttach: reviewTab ? null : addAttachment,
        onAttachFile: attachProjectFile,
        uiTargets,
      });
  }, [visible, scope, addSelection, addAttachment, attachProjectFile, reviewTab, uiTargets]);
  // 단계에 붙은 대화가 시스템 프롬프트로 받은 작업 맥락 (첫 메시지 위에 접어 보임, 목업 24-08)
  const contextBrief = contextBriefOf(plan, { tab: chatScope.id, session: chatSessionId });
  const chatTitle = sessions.find((item) => item.sessionId === chatSessionId)?.title ?? null;
  // ponytail 작업 기록 (턴마다 원장 행, PT-23)
  usePonytailLedger(root, chatTitle);
  // 보관한 대화를 열었으면 읽기 전용 (목업 10-06b): 입력창 자리에 [보관 해제하고 이어가기]
  const chatArchived = sessions.some((item) => item.sessionId === chatSessionId && item.archived);
  const updateSessionMeta = useUpdateSessionMeta(root, showError);
  const unarchiveChat = (): void => {
    chatSessionId &&
      void updateSessionMeta(chatSessionId, { archived: false }).then((done) => done && requestComposerFocus());
  };
  const {
    rewind,
    editAndResend,
    sendToBackground,
    clearSessionRules,
    send: sendChat,
    newChat,
    changeConfig,
    jobOutput,
  } = chat;
  // 팔레트의 ponytail 명령 (PT-13)
  usePonytailCommands(useCallback((text: string) => void sendChat(text, []), [sendChat]));
  const turnActions = useMemo(
    (): TurnActions => ({
      ...workspaceTurnActions,
      rewind,
      editAndResend,
      sendToBackground: (toolUseId) => void sendToBackground(toolUseId),
      clearSessionRules: () => void clearSessionRules(),
      sendMessage: (text) => void sendChat(text, []),
      changeConfig: (patch) => void changeConfig(patch),
      newChat: () => void newChat(),
      jobOutput,
    }),
    [
      workspaceTurnActions,
      rewind,
      editAndResend,
      sendToBackground,
      clearSessionRules,
      sendChat,
      changeConfig,
      newChat,
      jobOutput,
    ],
  );
  // 대화 개요 열 (대화 오른쪽): 헤더 버튼·⌘⇧O로 여닫음
  const chatOverviewOpen = useLayoutStore((state) => state.overviewOpen);
  const chatOverviewId = useId();
  return (
    <TurnActionsContext value={turnActions}>
      <AttachmentActionsContext value={attachmentActions}>
        {visible && (
          <PermissionRulesSheet
            client={client}
            open={rulesOpen}
            onOpenChange={setRulesOpen}
            onClearSession={turnActions.clearSessionRules}
          />
        )}
        {/* 대화 + 대화 개요 열: 개요는 지금 대화 하나의 정보라 대화 곁에 (좁으면 대화 위에 겹침 — theme.css chat-area) */}
        <div data-component="ChatArea" className="@container/chat-area relative flex min-h-0 flex-1">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <DropZone
              onFiles={(files) => void attach.addFiles(files)}
              onProjectItems={(items) => items.forEach((item) => attachProjectFile(item.path as ProjectPath))}
              disabled={!chatReady}
            >
              <ChatPanel
                archived={chatArchived}
                {...(contextBrief
                  ? {
                      intro: (
                        <AutoRequestBlock
                          view={planBriefView(contextBrief)}
                          text={contextBrief}
                          label="작업 맥락"
                          collapsed
                        />
                      ),
                    }
                  : {})}
                header={
                  <>
                    <ChatHeader
                      title={chatTitle}
                      onNewChat={chatReady ? () => void chat.newChat() : undefined}
                      onShowSessions={() =>
                        useLayoutStore.of(scope).getState().dispatch({ type: "activity", activity: "sessions" })
                      }
                      overviewOpen={chatOverviewOpen}
                      overviewId={chatOverviewId}
                      onToggleOverview={() => layoutDispatch({ type: "toggleOverview" })}
                      onCreatePlan={planKey && (plan === null || plan.closedAt !== null) ? createPlan : undefined}
                      {...(repo && chatSessionId
                        ? {
                            onFork: () =>
                              openNewWorkspaceSheet("", {
                                upToMessageId: null,
                                point:
                                  useChatStore.of(chatScope).getState().turns.at(-1)?.userText ?? chatTitle ?? "대화",
                              }),
                          }
                        : {})}
                    />
                    <ShipStatusBridge
                      client={client}
                      base={selfWorkspace?.base ?? null}
                      isWorkspace={selfWorkspace !== null && !selfWorkspace.isPrimary}
                      onSend={(text) => void turnGate.gatedSend(text)}
                      onReviewPr={(pr) =>
                        !chatReady
                          ? showError("Claude 연결을 기다리는 중입니다.")
                          : isOpenPlan(plan)
                            ? requestPlanReview(pr.number)
                            : onRequestPr(pr)
                      }
                      onSwitchBranch={(name) => branchActions.switchTo(name, false)}
                      onError={showError}
                      // 저장소 폴더 작업 공간은 보관할 수 없음 (git이 본 폴더를 지울 수 없음)
                      {...(selfWorkspace && multiWorkspace && !selfWorkspace.isPrimary
                        ? { onArchive: (summary) => void requestArchive(selfWorkspace.id, summary) }
                        : {})}
                    />
                    <SetupBanner ready={chatReady} onSend={(text) => void turnGate.gatedSend(text)} />
                    <ExternalUpdateBanner onReload={(sessionId) => void chat.resume(sessionId)} />
                    <BranchMismatchBanner
                      startBranch={sessions.find((item) => item.sessionId === chatSessionId)?.branch}
                      currentBranch={currentBranch}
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
                            command && useTerminalStore.of(scope).getState().queueInput(command);
                            layoutDispatch({ type: "bottomTab", tab: "terminal", reveal: true });
                          }}
                        />
                      ),
                    })}
                composer={
                  chatArchived ? (
                    <ArchivedSessionBar onUnarchive={unarchiveChat} />
                  ) : (
                    <>
                      {/* 리버스 SSH 대화: 연결이 없으면 대화 안에서 로그인 (목업 19) */}
                      <RsshLoginCard />
                      {/* 차례 대기 (설계 8.1): 동시 응답 한도가 차면 들고 있다가 차례가 오면 보냄 */}
                      <QueueNotice onStartNow={() => void turnGate.startNow()} onCancel={turnGate.cancel} />
                      {/* PR을 만든 뒤: AI 리뷰 → 확인 → 수정 → 병합 단계 (계획이 있으면 계획표가 마무리를 보임) */}
                      {!isOpenPlan(plan) && (
                        <PrFlowBand
                          client={client}
                          base={selfWorkspace?.base ?? null}
                          isWorkspace={selfWorkspace !== null && !selfWorkspace.isPrimary}
                          root={root}
                          onReview={(pr) =>
                            chatReady ? onRequestPr(pr) : showError("Claude 연결을 기다리는 중입니다.")
                          }
                          onSend={(text) => void turnGate.gatedSend(text)}
                          installed={skills}
                        />
                      )}
                      <SkillFlowBand skills={skills} />
                      {/* 계획 리뷰 채팅: 지적 목록 답을 계획 리뷰 기록으로 (화면 없음) */}
                      <PlanReviewRecorder root={root} branch={currentBranch} />
                      {/* 단계에 붙은 대화: 첫 메시지의 작업 맥락 · 세션 잇기 · Claude 제안 (화면 없음) */}
                      <PlanStepRecorder root={root} branch={currentBranch} />
                      {/* PR 코드 리뷰 대화: 리뷰 → 확인 → 수정을 버튼으로 이어감 (계획이 있으면 계획표 리뷰 행이 대신) */}
                      {!isOpenPlan(plan) && (
                        <ReviewFlowBar
                          root={root}
                          onSend={(text) => void turnGate.gatedSend(text)}
                          installed={skills}
                        />
                      )}
                      {reviewTab ? (
                        <p
                          data-component="ReviewTabNote"
                          className="mx-inset-panel mb-3 rounded-lg bg-surface-sunken px-inset-card py-3 text-callout text-fg-secondary"
                        >
                          이 대화는 리뷰어 Claude의 기록입니다. 코드를 쓴 Claude와 다른 Claude가 봅니다. 고칠 일은 위
                          계획표 리뷰 행에서 판정해 보내세요.
                        </p>
                      ) : (
                        <Composer
                          onSend={(text) => {
                            void turnGate.gatedSend(
                              text,
                              withActiveFile(
                                text,
                                attach.attachments,
                                activeFile.attached,
                                activeFile.kind,
                                activeFile.sent,
                                activeFile.focus,
                              ),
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
                          skills={skills}
                          onAppCommand={runAppCommand}
                          // # 메모리 (목업 14-11): CLAUDE.md에 한 줄, 프로젝트 파일이면 [열기]로 편집기에
                          checkMemoryTracked={async () => {
                            const result = await client.request("memory.info", {});
                            return result.ok && result.value.tracked;
                          }}
                          onSaveMemory={async (memoryScope, text) => {
                            const result = await client.request("memory.append", { scope: memoryScope, text });
                            result.ok
                              ? void toast.add({
                                  title: "메모리에 추가함",
                                  type: "success",
                                  description: result.value.path,
                                  ...(result.value.projectPath
                                    ? {
                                        actionProps: {
                                          children: "열기",
                                          onClick: () => openFile(result.value.projectPath as ProjectPath),
                                        },
                                      }
                                    : {}),
                                })
                              : showError(failureMessage("메모리에 추가하지 못했습니다.", result.error));
                            return result.ok;
                          }}
                          searchFiles={searchFiles}
                          onInterrupt={(trigger) => {
                            useChatStore
                              .of(chatScope)
                              .getState()
                              .dispatch({ type: "local.interruptRequested", trigger });
                            void chat.interrupt();
                          }}
                          onConfigChange={(patch) => void chat.changeConfig(patch)}
                          disabled={!chatReady}
                          disabledText={composerBlockedText(agent.status === "connected", preflight.state)}
                        />
                      )}
                    </>
                  )
                }
              />
            </DropZone>
          </div>
          {chatOverviewOpen && (
            <aside
              id={chatOverviewId}
              data-component="ChatOverview"
              aria-label="대화 개요"
              className="flex min-h-0 w-chat-overview shrink-0 flex-col border-l border-separator"
            >
              <OverviewPanel
                root={root}
                loadContext={chat.contextUsage}
                onOpenFile={openFile}
                onOpenInBrowser={turnActions.openInBrowser}
                onStopJob={(taskId) => void chat.stopJob(taskId)}
                onShowJobs={() => layoutDispatch({ type: "bottomTab", tab: "jobs", reveal: true })}
                onClose={() => layoutDispatch({ type: "toggleOverview" })}
              />
            </aside>
          )}
        </div>
        {/* 대화 전환 확인: 응답 중·승인 대기·대기 메시지를 조용히 멈추지 않음, 기본 포커스는 취소 */}
        <AlertDialog
          open={chat.switchPrompt !== null}
          onOpenChange={(open) => open || chat.cancelSwitch()}
          title={chat.switchPrompt?.title ?? ""}
          description={chat.switchPrompt?.description ?? ""}
          confirmLabel={chat.switchPrompt?.confirm ?? ""}
          onConfirm={chat.confirmSwitch}
          defaultFocus="cancel"
          // 멈추지 않고 동시에 하려면 (설계 6.2): 새 작업 공간 시트를 입력 중인 글로 채워 엶
          extraAction={{
            label: "새 작업 공간에서 시작",
            onClick: () => {
              chat.cancelSwitch();
              openNewWorkspaceSheet(useComposerDraft.of(chatScope).getState().text);
            },
          }}
        />
      </AttachmentActionsContext>
    </TurnActionsContext>
  );
};

/**
 * 대화 탭 화면 틀: 그 탭 범위를 씌움 (안의 대화 스토어·Host·메뉴 명령이 이 탭 것)
 * 숨긴 탭도 마운트된 채 (응답·승인·차례 대기가 이어짐), 보이는 탭만 data-active
 */
export const ChatTabView: React.FC<{ readonly chat: WorkspaceScope; readonly visible: boolean } & ChatTabShared> = (
  props,
) => (
  <ChatScopeContext.Provider value={props.chat}>
    <div
      data-chat-tab={props.chat.id}
      data-active={props.visible || undefined}
      className={props.visible ? "flex min-h-0 flex-1 flex-col" : "hidden"}
    >
      <ChatTabBody {...props} />
    </div>
  </ChatScopeContext.Provider>
);

import { useStore } from "zustand";
import { type ResourceLevel, resourceLevelOf } from "#shared/domain/resources.mts";
import {
  type ChatTabsState,
  activatedChatTab,
  closedChatTab,
  isExtraChat,
  openedChatTab,
  reorderedChatTabs,
  tabWithSession,
} from "#shared/domain/chat-tabs.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { type WorkspaceScope, chatOf, chatScopeFor, dropChatScope, rootOf, useScope } from "../../stores/scope.mts";
import { type ChatState, useChatStore } from "../../stores/chat.mts";
import { requestComposerFocus } from "../../stores/composer-focus.mts";
import { type ChatCommands, useChatCommands } from "../../stores/chat-actions.mts";
import { dropUnstartedLinks } from "../../stores/plans.mts";
import { useRsshTarget } from "../../stores/rssh-target.mts";
import { releaseRssh } from "../rssh/rssh-link.mts";
import { refreshResources, useResourceStore } from "../resources/use-resources.mts";

// 대화 탭 동작 (작업 공간 하나에 Claude 대화 여러 개): 탭 목록은 작업 공간 범위에, 탭마다 대화 범위·agent Host

// 이 작업 공간의 대화 탭 목록·활성 탭
export const useChatTabs = (): ChatTabsState => useStore(useScope().tabs);

const update = (scope: WorkspaceScope, next: (state: ChatTabsState) => ChatTabsState): void => {
  const tabs = rootOf(scope).tabs;
  const after = next(tabs.getState());
  after !== tabs.getState() && tabs.setState(after, true);
};

/**
 * 새 대화 탭 (활성 탭 뒤, 바로 활성): 그 탭 화면이 뜨면 agent Host가 생김
 * @returns 새 탭 범위
 */
export const openChatTab = (scope: WorkspaceScope): WorkspaceScope => {
  const root = rootOf(scope);
  const opened = openedChatTab(root.tabs.getState(), root.id);
  root.tabs.setState(opened.state, true);
  requestAnimationFrame(requestComposerFocus);
  return chatScopeFor(root, opened.id);
};

/**
 * [+] 새 대화 탭 버튼 (탭 막대·겹친 대화 머리 공용): 리소스 수준·툴팁·열기
 * @returns open은 열 때의 리소스 수준 (위험이면 탭 막대가 한 줄 안내)
 */
export const useAddChatTab = (): {
  readonly level: ResourceLevel;
  readonly title: string;
  readonly open: () => ResourceLevel;
} => {
  const scope = useScope();
  const snapshot = useResourceStore((state) => state.snapshot);
  const level = snapshot ? resourceLevelOf(snapshot) : "normal";
  const title =
    level === "normal"
      ? "대화 탭 추가"
      : snapshot && snapshot.running >= snapshot.maxRunning
        ? `대화 탭 추가 · 보내면 차례를 기다립니다 (응답 중 ${snapshot.running}/${snapshot.maxRunning})`
        : "대화 탭 추가 · 메모리가 빠듯합니다";
  const open = (): ResourceLevel => {
    openChatTab(scope);
    void refreshResources();
    return level;
  };
  return { level, title, open };
};

// 새 탭이 Claude에 연결되기를 기다리는 한도
const OPEN_CHAT_TIMEOUT_MS = 30_000;

/**
 * 새 대화 탭을 열고 그 탭이 Claude에 연결되면 명령을 돌려줌 (Git 패널의 PR·리뷰·충돌 해결 요청용)
 * @returns 연결된 탭의 명령, 한도 안에 연결되지 않으면 null
 */
export const openConnectedChatTab = (scope: WorkspaceScope): Promise<ChatCommands | null> =>
  openConnectedChat(scope).then((opened) => opened?.commands ?? null);

/**
 * 새 대화 탭을 열고 연결되면 그 탭 id와 명령 (작업 리뷰 대화: 탭 id로 읽기 전용을 표시)
 * @returns 한도 안에 연결되지 않으면 null
 */
export const openConnectedChat = (
  scope: WorkspaceScope,
): Promise<{ readonly id: string; readonly commands: ChatCommands } | null> => {
  const chat = openChatTab(scope);
  return connectedCommands(chat).then((commands) => commands && { id: chat.id, commands });
};

/**
 * 대화 탭이 Claude에 연결되면 그 명령 (이미 연결됐으면 바로)
 * @param chat - 대화 탭 범위 (작업 공간 범위면 보이는 탭)
 * @returns 한도 안에 연결되지 않으면 null
 */
export const connectedCommands = (chat: WorkspaceScope): Promise<ChatCommands | null> => {
  const api = useChatCommands.of(chat);
  return new Promise((resolve) => {
    const timer = setTimeout(() => (unsubscribe(), resolve(null)), OPEN_CHAT_TIMEOUT_MS);
    const settle = (commands: ChatCommands | null): void => {
      if (!commands) return;
      clearTimeout(timer);
      unsubscribe();
      resolve(commands);
    };
    const unsubscribe = api.subscribe((state) => settle(state.commands));
    settle(api.getState().commands);
  });
};

export const activateChatTab = (scope: WorkspaceScope, id: string): void =>
  update(scope, (state) => activatedChatTab(state, id));

// 탭의 대화 세션 id: 불러오는 중이면 고른 대화 (대화 헤더 제목·목록 선택과 같은 값)
export const sessionIdOf = (state: Pick<ChatState, "loadingSession" | "session" | "resumed">): string | null =>
  state.loadingSession ?? state.session?.id ?? state.resumed?.sessionId ?? null;

// 탭마다 대화 세션 id (이어가기 판정·"탭에 열림" 표시)
export const tabSessionsOf = (
  scope: WorkspaceScope,
): readonly { readonly id: string; readonly sessionId: string | null }[] =>
  rootOf(scope)
    .tabs.getState()
    .ids.map((id) => ({ id, sessionId: sessionIdOf(useChatStore.of(chatScopeFor(scope, id)).getState()) }));

/**
 * 이어가기 (사이드 대화 목록·⌘K·겹친 대화 팝오버 공용, V2 C8): 다른 탭에 열린 대화면 그 탭으로, 아니면 활성 탭에서 이어가기
 * @returns 대화가 바뀌었는지 (지금 탭의 대화거나 전환 확인을 취소하면 false)
 */
export const resumeOrActivate = (scope: WorkspaceScope, sessionId: string): Promise<boolean> => {
  const { active } = rootOf(scope).tabs.getState();
  const tabs = tabSessionsOf(scope);
  const other = tabWithSession(tabs, sessionId, active);
  const here = tabs.find((tab) => tab.id === active)?.sessionId === sessionId;
  return here
    ? Promise.resolve(false)
    : other
      ? (activateChatTab(scope, other), Promise.resolve(true))
      : (useChatCommands.of(chatOf(scope)).getState().commands?.resume(sessionId) ?? Promise.resolve(false));
};

export const reorderChatTabs = (scope: WorkspaceScope, ids: readonly string[]): void =>
  update(scope, (state) => reorderedChatTabs(state, ids));

/**
 * 대화 탭 닫기 (마지막 하나는 닫지 않음): 더한 탭이면 그 Host를 멈추고 상태를 버림 — 대화 기록은 대화 목록에 남음
 * 첫 탭(작업 공간 Host)을 닫으면 Host는 작업 공간 것으로 계속 (대화 목록·커밋 메시지용), 대화는 탭 화면이 멈춤
 */
export const closeChatTab = (scope: WorkspaceScope, id: string): void => {
  const before = rootOf(scope).tabs.getState();
  // 첫 탭은 작업 공간 Host를 같이 쓰므로 그 대화만 멈춤 (더한 탭은 Host째 멈춤)
  const reset = isExtraChat(id) ? null : useChatCommands.of(chatScopeFor(scope, id)).getState().commands?.reset;
  update(scope, (state) => closedChatTab(state, id));
  const closed = rootOf(scope).tabs.getState() !== before;
  closed && reset && void reset();
  // 리버스 SSH 대화면 연결을 놓음 (같은 서버를 쓰는 대화가 남지 않으면 Main이 닫음, 목업 19)
  closed && releaseRssh(useRsshTarget.of(chatScopeFor(scope, id)), id);
  closed && isExtraChat(id) && hasAdeBridge() && void window.ade.invoke("workspaces.closeChat", { chatId: id });
  closed && dropChatScope(scope, id);
  closed && dropUnstartedLinks(id);
};

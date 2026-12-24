import type { MainEvent } from "#shared/ipc/main.contract.mts";
import { type WorkspaceScope, chatOf, enteredScope, rootOf, runInScope } from "../stores/scope.mts";

/**
 * 이 작업 공간 범위가 받을 Main 이벤트인지 (화면 하나에 작업 공간이 여럿 — 설계 13.1 B안)
 * 작업 공간을 가리키는 이벤트는 그 작업 공간만, 메뉴 명령·알림 클릭 같은 사용자 명령은 들어가 있는 작업 공간만
 */
export const isForScope = (event: MainEvent, scope: WorkspaceScope, entered: WorkspaceScope): boolean =>
  event.type === "host.crashed" || event.type === "host.restarted" || event.type === "notify.clicked"
    ? event.workspaceId === scope.id
    : event.type === "workspaces.turnGranted" || event.type === "workspaces.openFile"
      ? event.id === scope.id
      : event.type === "menu.command"
        ? entered === scope
        : true;

/**
 * 작업 공간 범위의 Main 이벤트 구독: 이 범위 것만, 그 범위에서 처리
 * @returns 구독 해제
 */
export const onScopeEvent = (scope: WorkspaceScope, listener: (event: MainEvent) => void): (() => void) =>
  window.ade.onMainEvent(
    (event) => isForScope(event, scope, enteredScope()) && runInScope(scope, () => listener(event)),
  );

/**
 * 대화 탭 범위가 받을 Main 이벤트인지: 그 탭을 가리키는 이벤트(Host 크래시·차례)는 그 탭만,
 * 메뉴 명령은 들어가 있는 작업 공간의 활성 탭만, 작업 공간 이벤트는 받지 않음
 */
export const isForChat = (event: MainEvent, chat: WorkspaceScope, entered: WorkspaceScope): boolean =>
  event.type === "host.crashed" || event.type === "host.restarted"
    ? event.workspaceId === chat.id
    : event.type === "workspaces.turnGranted"
      ? event.id === chat.id
      : event.type === "menu.command"
        ? entered === rootOf(chat) && chatOf(entered) === chat
        : false;

/**
 * 대화 탭 범위의 Main 이벤트 구독 (입력창·승인 카드·대화 컨트롤러): 그 탭 범위에서 처리
 * @returns 구독 해제
 */
export const onChatEvent = (chat: WorkspaceScope, listener: (event: MainEvent) => void): (() => void) =>
  window.ade.onMainEvent((event) => isForChat(event, chat, enteredScope()) && runInScope(chat, () => listener(event)));

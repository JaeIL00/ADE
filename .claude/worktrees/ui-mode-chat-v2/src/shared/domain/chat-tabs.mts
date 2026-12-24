// 대화 탭 (작업 공간 하나에 Claude 대화 여러 개): 탭마다 범위 id와 Agent Host가 따로
// 첫 탭은 작업 공간 id 그대로 (예전처럼 작업 공간 Host의 대화), 더한 탭은 "작업공간id#n"

export const CHAT_TAB_SEPARATOR = "#";

export type ChatTabsState = {
  // 탭 순서 (첫 탭이 개요 그리드에 보임)
  readonly ids: readonly string[];
  readonly active: string;
  // 다음 탭 번호 (닫은 번호를 다시 쓰지 않음: 닫는 중인 Host와 겹치지 않게)
  readonly next: number;
};

export const initialChatTabs = (workspaceId: string): ChatTabsState => ({
  ids: [workspaceId],
  active: workspaceId,
  next: 2,
});

// 대화 탭 id → 작업 공간 id ("ws#3" → "ws", 첫 탭은 그대로)
export const workspaceIdOfChat = (chatId: string): string => chatId.split(CHAT_TAB_SEPARATOR)[0] ?? chatId;

// 더한 대화 탭인지 (첫 탭이 아닌)
export const isExtraChat = (chatId: string): boolean => chatId.includes(CHAT_TAB_SEPARATOR);

/**
 * 새 탭: 활성 탭 바로 뒤에 열고 활성으로
 * @returns 새 상태와 새 탭 id
 */
export const openedChatTab = (
  state: ChatTabsState,
  workspaceId: string,
): { readonly state: ChatTabsState; readonly id: string } => {
  const id = `${workspaceId}${CHAT_TAB_SEPARATOR}${state.next}`;
  const at = state.ids.indexOf(state.active) + 1;
  return {
    id,
    state: { ids: [...state.ids.slice(0, at), id, ...state.ids.slice(at)], active: id, next: state.next + 1 },
  };
};

/**
 * 탭 닫기: 마지막 하나는 닫지 않음, 활성 탭이면 오른쪽(없으면 왼쪽) 이웃이 활성
 */
export const closedChatTab = (state: ChatTabsState, id: string): ChatTabsState => {
  const index = state.ids.indexOf(id);
  const ids = state.ids.filter((item) => item !== id);
  return index < 0 || ids.length === 0
    ? state
    : {
        ...state,
        ids,
        active: state.active === id ? (ids[Math.min(index, ids.length - 1)] ?? ids[0] ?? id) : state.active,
      };
};

// 탭 고르기 (없는 탭이면 그대로)
export const activatedChatTab = (state: ChatTabsState, id: string): ChatTabsState =>
  state.ids.includes(id) && state.active !== id ? { ...state, active: id } : state;

// 끌어 놓아 순서 바꾸기 (같은 탭 집합일 때만)
export const reorderedChatTabs = (state: ChatTabsState, ids: readonly string[]): ChatTabsState =>
  ids.length === state.ids.length && ids.every((id) => state.ids.includes(id)) ? { ...state, ids } : state;

/**
 * 같은 대화가 두 탭에서 이어지지 않게: 그 대화를 가진 다른 탭 (V2 C8)
 * @returns 활성이 아닌 탭 중 첫 탭 id, 없거나 지금 탭의 대화면 null
 */
export const tabWithSession = (
  tabs: readonly { readonly id: string; readonly sessionId: string | null }[],
  sessionId: string,
  active: string,
): string | null => tabs.find((tab) => tab.id !== active && tab.sessionId === sessionId)?.id ?? null;

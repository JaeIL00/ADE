import { createContext, useContext } from "react";
import { type StateCreator, type StoreApi, createStore, useStore } from "zustand";
import { PRIMARY_WORKSPACE_ID } from "#shared/domain/workspace.mts";
import { type ChatTabsState, initialChatTabs } from "#shared/domain/chat-tabs.mts";

// 작업 공간 범위 (설계 13.1 B안): 화면 하나에 작업 공간마다 스토어 묶음 — 들어가면 그 묶음을 보는 화면이 보임

export type WorkspaceScope = {
  readonly id: string;
  // 범위 스토어 (처음 쓸 때 만듦)
  readonly stores: Map<symbol, StoreApi<unknown>>;
  // 대화 탭 범위면 그 작업 공간 범위 (작업 공간 범위는 null)
  readonly parent: WorkspaceScope | null;
  // 작업 공간 범위의 대화 탭 목록·활성 탭 (대화 탭 범위에서는 쓰지 않음)
  readonly tabs: StoreApi<ChatTabsState>;
  // 작업 공간 범위의 대화 탭 범위 (탭 id → 범위, 첫 탭도 작업 공간과 같은 id의 따로인 범위)
  readonly chats: Map<string, WorkspaceScope>;
};

export const createScope = (id: string, parent: WorkspaceScope | null = null): WorkspaceScope => ({
  id,
  stores: new Map(),
  parent,
  tabs: createStore<ChatTabsState>()(() => initialChatTabs(id)),
  chats: new Map(),
});

// 작업 공간 범위 (대화 탭 범위면 그 부모)
export const rootOf = (scope: WorkspaceScope): WorkspaceScope => scope.parent ?? scope;

// 저장소 폴더 작업 공간 범위 = 기본 범위 (테스트·작업 공간이 정해지기 전에도 여기로)
export const DEFAULT_SCOPE = createScope(PRIMARY_WORKSPACE_ID);

// 작업 공간 id → 범위 (한 번 만들면 작업 공간을 지울 때까지 유지: 숨겨도 상태가 남음)
const scopes = new Map<string, WorkspaceScope>([[DEFAULT_SCOPE.id, DEFAULT_SCOPE]]);

export const scopeFor = (id: string): WorkspaceScope => {
  const existing = scopes.get(id);
  const scope = existing ?? createScope(id);
  !existing && scopes.set(id, scope);
  return scope;
};

/**
 * 대화 탭 범위 (작업 공간 범위 안에 탭마다 하나, 처음 쓸 때 만듦)
 * @param chatId - 탭 id (첫 탭은 작업 공간 id, 더한 탭은 "작업공간id#n")
 */
export const chatScopeFor = (workspace: WorkspaceScope, chatId: string): WorkspaceScope => {
  const root = rootOf(workspace);
  const existing = root.chats.get(chatId);
  const scope = existing ?? createScope(chatId, root);
  !existing && root.chats.set(chatId, scope);
  return scope;
};

// 지금 보이는 대화 탭 범위 (대화 탭 범위면 그 자신)
export const chatOf = (scope: WorkspaceScope): WorkspaceScope =>
  scope.parent ? scope : chatScopeFor(scope, scope.tabs.getState().active);

// 닫은 대화 탭의 상태를 버림
export const dropChatScope = (workspace: WorkspaceScope, chatId: string): void => {
  rootOf(workspace).chats.delete(chatId);
};

// 작업 공간을 보관·삭제하면 그 범위의 상태를 버림 (저장소 폴더 범위는 남김, 대화 탭 범위는 작업 공간 안이라 함께)
export const dropScope = (id: string): void => {
  id !== DEFAULT_SCOPE.id && scopes.delete(id);
};

// 지금 들어가 있는 작업 공간 범위 (메뉴·단축키 같은 사용자 명령이 갈 곳)
// current: 뒤에 있는 작업 공간의 Host 이벤트를 처리하는 동안만 그 범위 (동기 실행 구간)
const active: { scope: WorkspaceScope; current: WorkspaceScope | null } = { scope: DEFAULT_SCOPE, current: null };

// getState·setState가 갈 범위: 처리 중인 이벤트의 범위, 없으면 들어가 있는 범위
export const activeScope = (): WorkspaceScope => active.current ?? active.scope;

// 들어가 있는 범위 (이벤트 처리 중이어도)
export const enteredScope = (): WorkspaceScope => active.scope;

export const setActiveScope = (scope: WorkspaceScope): void => {
  active.scope = scope;
};

/**
 * 그 범위에서 실행 (Host 이벤트·Main 이벤트 처리): 안에서 부르는 스토어 함수가 그 범위로 감
 * @returns fn의 반환값
 */
export const runInScope = <R,>(scope: WorkspaceScope, fn: () => R): R => {
  const previous = active.current;
  active.current = scope;
  try {
    return fn();
  } finally {
    active.current = previous;
  }
};

export const ScopeContext = createContext<WorkspaceScope>(DEFAULT_SCOPE);

// 이 컴포넌트가 속한 작업 공간 범위 (대화 탭 안에서도 작업 공간)
export const useScope = (): WorkspaceScope => useContext(ScopeContext);

// 대화 탭 화면이 씌우는 그 탭 범위 (밖이면 null → 활성 탭)
export const ChatScopeContext = createContext<WorkspaceScope | null>(null);

/**
 * 이 컴포넌트의 대화 범위: 대화 탭 안이면 그 탭, 밖(상태 바·하단 패널·대화 목록)이면 작업 공간의 활성 탭
 */
export const useChatScope = (): WorkspaceScope => {
  const explicit = useContext(ChatScopeContext);
  const workspace = useScope();
  const active = useStore(workspace.tabs, (state) => state.active);
  return explicit ?? chatScopeFor(workspace, active);
};

// 이 범위가 지금 보이는지 (들어간 작업 공간): 숨긴 작업 공간은 GPU·렌더 비용을 줄임
export const ScopeVisibleContext = createContext(true);

export const useScopeVisible = (): boolean => useContext(ScopeVisibleContext);

// 범위 스토어 훅: 구독은 컴포넌트가 속한 범위, getState·setState는 지금 범위 (사용자 명령용)
export type ScopedStore<T> = {
  (): T;
  <U>(selector: (state: T) => U): U;
  readonly getState: () => T;
  readonly setState: StoreApi<T>["setState"];
  readonly subscribe: StoreApi<T>["subscribe"];
  readonly getInitialState: () => T;
  // 정한 범위의 스토어 (뒤에 있는 작업 공간의 이벤트·비동기 결과를 제 범위에 넣을 때)
  readonly of: (scope: WorkspaceScope) => StoreApi<T>;
  // 컴포넌트가 속한 범위의 스토어 (훅 안 콜백에서 getState·setState)
  readonly useApi: () => StoreApi<T>;
};

// 스토어가 사는 곳: 작업 공간 (탐색기·에디터·Git…) 또는 대화 탭 (대화·입력창·승인…)
type ScopeLevel = "workspace" | "chat";

const scopedOf = <T,>(initializer: StateCreator<T, [], []>, level: ScopeLevel): ScopedStore<T> => {
  const key = Symbol();
  // 작업 공간 스토어는 대화 탭 범위로 불러도 그 작업 공간 것, 대화 스토어는 작업 공간 범위로 부르면 보이는 탭 것
  const of = (scope: WorkspaceScope): StoreApi<T> => {
    const home = level === "chat" ? chatOf(scope) : rootOf(scope);
    const existing = home.stores.get(key) as StoreApi<T> | undefined;
    const store = existing ?? createStore<T>()(initializer);
    !existing && home.stores.set(key, store as StoreApi<unknown>);
    return store;
  };
  // 사용자 명령·이벤트 처리 범위: 대화 스토어는 그 작업 공간의 활성 탭 (대화 탭 이벤트 처리 중이면 그 탭)
  const current = (): WorkspaceScope => activeScope();
  const useApi = (): StoreApi<T> =>
    // eslint-disable-next-line react-hooks/rules-of-hooks -- 단계는 스토어마다 고정이라 늘 같은 훅
    of(level === "chat" ? useChatScope() : useScope());
  const hook = <U,>(selector?: (state: T) => U): T | U =>
    // eslint-disable-next-line react-hooks/rules-of-hooks -- 범위는 컨텍스트로 늘 같은 순서
    useStore(useApi(), selector ?? ((state: T) => state as unknown as U));
  return Object.assign(hook, {
    getState: () => of(current()).getState(),
    setState: ((...args: Parameters<StoreApi<T>["setState"]>) =>
      of(current()).setState(...args)) as StoreApi<T>["setState"],
    subscribe: (listener: Parameters<StoreApi<T>["subscribe"]>[0]) => of(current()).subscribe(listener),
    getInitialState: () => of(current()).getInitialState(),
    of,
    useApi,
  }) as ScopedStore<T>;
};

/**
 * zustand create 대신: 작업 공간마다 따로인 스토어
 * create<T>()(initializer)와 create<T>(initializer) 두 꼴을 모두 받음
 */
export const createScoped: {
  <T>(): (initializer: StateCreator<T, [], []>) => ScopedStore<T>;
  <T>(initializer: StateCreator<T, [], []>): ScopedStore<T>;
} = (<T,>(initializer?: StateCreator<T, [], []>) =>
  initializer
    ? scopedOf(initializer, "workspace")
    : (next: StateCreator<T, [], []>) => scopedOf(next, "workspace")) as never;

/**
 * 대화 탭마다 따로인 스토어 (대화·입력창·승인 대기열…): 탭 밖에서 쓰면 활성 탭 것
 */
export const createChatScoped: {
  <T>(): (initializer: StateCreator<T, [], []>) => ScopedStore<T>;
  <T>(initializer: StateCreator<T, [], []>): ScopedStore<T>;
} = (<T,>(initializer?: StateCreator<T, [], []>) =>
  initializer ? scopedOf(initializer, "chat") : (next: StateCreator<T, [], []>) => scopedOf(next, "chat")) as never;

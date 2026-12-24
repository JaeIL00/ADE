import { createScoped } from "./scope.mts";

type SearchState = {
  readonly query: string;
  readonly caseSensitive: boolean;
  // 접은 결과 노드 key (기본은 모두 펼침)
  readonly collapsed: ReadonlySet<string>;
  readonly setQuery: (query: string) => void;
  readonly toggleCase: () => void;
  readonly toggle: (key: string) => void;
  readonly setCollapsed: (keys: Iterable<string>) => void;
  readonly reset: () => void;
};

const initial = { query: "", caseSensitive: false, collapsed: new Set<string>() } as const;

// 코드 검색 상태: 사이드 패널을 바꿔도 유지 (프로젝트를 열 때 reset)
export const useSearchStore = createScoped<SearchState>()((set) => ({
  ...initial,
  // 새 검색이면 접기 상태 초기화
  setQuery: (query) => set((state) => (state.query === query ? state : { query, collapsed: new Set() })),
  toggleCase: () => set((state) => ({ caseSensitive: !state.caseSensitive })),
  toggle: (key) =>
    set((state) => {
      const next = new Set(state.collapsed);
      state.collapsed.has(key) ? next.delete(key) : next.add(key);
      return { collapsed: next };
    }),
  setCollapsed: (keys) => set({ collapsed: new Set(keys) }),
  reset: () => set({ ...initial, collapsed: new Set() }),
}));

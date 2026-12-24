import type { QueryClient } from "@tanstack/react-query";
import { create } from "zustand";

// 작업 공간별 지금 쿼리 캐시 (설계 v0.4 그리드): 그리드 칸이 다른 작업 공간의 Git 상태·PR을 그 캐시로 읽음
// 작업 화면이 열 때마다 새 캐시를 만들고 여기에 걸어 둠 (창에 하나)
export const useQueryClients = create<{ readonly byScope: Readonly<Record<string, QueryClient>> }>(() => ({
  byScope: {},
}));

export const registerQueryClient = (scopeId: string, client: QueryClient): (() => void) => {
  useQueryClients.setState((state) => ({ byScope: { ...state.byScope, [scopeId]: client } }));
  // 같은 캐시일 때만 내림 (새로 연 화면이 먼저 걸었으면 그대로)
  return () =>
    useQueryClients.setState((state) =>
      state.byScope[scopeId] === client
        ? { byScope: Object.fromEntries(Object.entries(state.byScope).filter(([id]) => id !== scopeId)) }
        : state,
    );
};

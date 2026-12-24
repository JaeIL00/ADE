import { createScoped } from "./scope.mts";
import type { CloseTarget } from "../app/close-target.mts";

// ⌘W 탭 닫기 요청: 편집기·터미널이 각자 받아 활성 탭을 닫음 (token으로 같은 요청 반복 구분)
type CloseRequest = { readonly target: Exclude<CloseTarget, "window"> | null; readonly token: number };

export const useCloseRequest = createScoped<CloseRequest>(() => ({ target: null, token: 0 }));

export const requestTabClose = (target: Exclude<CloseTarget, "window">): void =>
  useCloseRequest.setState((state) => ({ target, token: state.token + 1 }));

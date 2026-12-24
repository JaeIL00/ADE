import { type WorkspaceScope, activeScope, createScoped } from "./scope.mts";

// 다른 화면(턴 변경 요약·팔레트)에서 Git 패널 커밋 메시지로 포커스 요청: 패널이 요청 뒤에 마운트돼도 한 번 받아 처리
// generate: 포커스와 함께 AI 메시지 생성까지 (팔레트 "AI로 커밋 메시지 생성")
type CommitFocus = { readonly pending: boolean; readonly generate: boolean };

export const useCommitFocus = createScoped<CommitFocus>(() => ({ pending: false, generate: false }));

export const requestCommitFocus = (generate = false): void => useCommitFocus.setState({ pending: true, generate });

// 처리한 요청 비우기 (커밋 입력 effect에서 부름 — 그 작업 공간 범위로)
export const clearCommitFocus = (scope: WorkspaceScope = activeScope()): void =>
  useCommitFocus.of(scope).setState({ pending: false, generate: false });

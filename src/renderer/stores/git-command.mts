import { type WorkspaceScope, activeScope, createScoped } from "./scope.mts";

// 팔레트에서 고른 Git 동작 (푸시·풀·모두 stage·PR): Git 패널이 열리면(요청 뒤에 마운트돼도) 한 번 받아 버튼과 같은 길로 실행
export type GitCommand = "push" | "pull" | "stageAll" | "pr";

type GitCommandState = { readonly pending: GitCommand | null };

export const useGitCommand = createScoped<GitCommandState>(() => ({ pending: null }));

export const requestGitCommand = (command: GitCommand): void => useGitCommand.setState({ pending: command });

// 처리한 요청 비우기 (Git 패널 effect에서 부름 — 그 작업 공간 범위로)
export const clearGitCommand = (scope: WorkspaceScope = activeScope()): void =>
  useGitCommand.of(scope).setState({ pending: null });

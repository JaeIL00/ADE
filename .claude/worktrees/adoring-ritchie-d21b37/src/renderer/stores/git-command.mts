import { create } from "zustand";

// 팔레트에서 고른 Git 동작 (푸시·풀·모두 stage·PR): Git 패널이 열리면(요청 뒤에 마운트돼도) 한 번 받아 버튼과 같은 길로 실행
export type GitCommand = "push" | "pull" | "stageAll" | "pr";

type GitCommandState = { readonly pending: GitCommand | null };

export const useGitCommand = create<GitCommandState>(() => ({ pending: null }));

export const requestGitCommand = (command: GitCommand): void => useGitCommand.setState({ pending: command });

export const clearGitCommand = (): void => useGitCommand.setState({ pending: null });

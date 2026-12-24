import { create } from "zustand";

// 다른 화면(턴 변경 요약·팔레트)에서 Git 패널 커밋 메시지로 포커스 요청: 패널이 요청 뒤에 마운트돼도 한 번 받아 처리
// generate: 포커스와 함께 AI 메시지 생성까지 (팔레트 "AI로 커밋 메시지 생성")
type CommitFocus = { readonly pending: boolean; readonly generate: boolean };

export const useCommitFocus = create<CommitFocus>(() => ({ pending: false, generate: false }));

export const requestCommitFocus = (generate = false): void => useCommitFocus.setState({ pending: true, generate });

export const clearCommitFocus = (): void => useCommitFocus.setState({ pending: false, generate: false });

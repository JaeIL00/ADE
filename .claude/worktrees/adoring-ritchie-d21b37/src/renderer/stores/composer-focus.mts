import { create } from "zustand";

// 다른 화면(끝난 승인·질문 카드 등)에서 입력창으로 포커스 요청
// restore: 입력창이 비어 있으면 넣을 글 (되감은 메시지를 고쳐 다시 보내게, 목업 14-07)
type ComposerFocus = { readonly pending: boolean; readonly restore: string | null };

export const useComposerFocus = create<ComposerFocus>(() => ({ pending: false, restore: null }));

export const requestComposerFocus = (): void => useComposerFocus.setState({ pending: true });

export const requestComposerRestore = (text: string): void =>
  useComposerFocus.setState({ pending: true, restore: text });

export const clearComposerFocus = (): void => useComposerFocus.setState({ pending: false, restore: null });

// 되돌릴 글: 쓰던 글이 있으면 덮지 않음 (사용자가 쓰던 것이 우선)
export const restoredText = (current: string, restore: string | null): string | null =>
  restore && current.trim() === "" ? restore : null;

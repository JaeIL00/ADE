import { type WorkspaceScope, activeScope, createChatScoped } from "./scope.mts";

// 다른 화면(끝난 승인·질문 카드 등)에서 입력창으로 포커스 요청
// restore: 입력창이 비어 있으면 넣을 글 (되감은 메시지를 고쳐 다시 보내게, 목업 14-07)
// insert: 커서 자리에 넣을 글 (스킬 메뉴바의 "/이름 ", 보내지 않음)
// returned: CLI에 닿지 못해 되돌린 글 (쓰던 글이 있어도 그 앞에 붙여 둘 다 남김)
type ComposerFocus = {
  readonly pending: boolean;
  readonly restore: string | null;
  readonly insert: string | null;
  readonly returned: string | null;
};

export const useComposerFocus = createChatScoped<ComposerFocus>(() => ({
  pending: false,
  restore: null,
  insert: null,
  returned: null,
}));

export const requestComposerFocus = (): void => useComposerFocus.setState({ pending: true });

export const requestComposerRestore = (text: string, scope: WorkspaceScope = activeScope()): void =>
  useComposerFocus.of(scope).setState({ pending: true, restore: text });

export const requestComposerReturn = (text: string, scope: WorkspaceScope): void =>
  useComposerFocus.of(scope).setState({ pending: true, returned: text });

export const requestComposerInsert = (text: string): void => useComposerFocus.setState({ pending: true, insert: text });

// 처리한 요청 비우기 (입력창 effect에서 부름 — 그 작업 공간 범위로)
export const clearComposerFocus = (scope: WorkspaceScope = activeScope()): void =>
  useComposerFocus.of(scope).setState({ pending: false, restore: null, insert: null, returned: null });

// 되돌릴 글: 쓰던 글이 있으면 덮지 않음 (사용자가 쓰던 것이 우선)
export const restoredText = (current: string, restore: string | null): string | null =>
  restore && current.trim() === "" ? restore : null;

export const returnedText = (current: string, returned: string): string =>
  current.trim() === "" ? returned : `${returned}\n\n${current}`;

/**
 * 선택 영역을 글로 바꿈 (선택이 없으면 커서 자리에 끼움)
 * @returns 바뀐 글과 넣은 글 뒤 커서
 */
export const insertedText = (
  current: string,
  start: number,
  end: number,
  insert: string,
): { readonly text: string; readonly caret: number } => {
  // 단어에 붙으면 /스킬로 읽히지 않아 앞에 공백
  const glue = start > 0 && !/\s/.test(current[start - 1] ?? "") ? " " : "";
  const placed = glue + insert;
  return { text: current.slice(0, start) + placed + current.slice(end), caret: start + placed.length };
};

import { createChatScoped } from "./scope.mts";

// 입력창에 쓰는 중인 글 (대화 전환 확인의 [새 작업 공간에서 시작]이 시트를 이 글로 채움, 설계 6.2)
export const useComposerDraft = createChatScoped<{ readonly text: string }>(() => ({ text: "" }));

import { createChatScoped } from "./scope.mts";

// 다시 들어온 첨부 강조 (목업 03: 같은 파일을 다시 놓으면 추가 대신 기존 칩을 잠깐 강조)
type AttachmentFlash = {
  readonly ids: readonly string[];
  // 같은 칩을 또 강조할 때 애니메이션을 처음부터 (카드가 이 값을 열쇠로 다시 그림)
  readonly token: number;
};

export const useAttachmentFlash = createChatScoped<AttachmentFlash>(() => ({ ids: [], token: 0 }));

// 기존 첨부 강조
export const flashAttachments = (ids: readonly string[]): void => {
  ids.length > 0 && useAttachmentFlash.setState((state) => ({ ids, token: state.token + 1 }));
};

// 이 첨부의 강조 순번 (강조 대상이 아니면 0)
export const useFlashToken = (id: string): number =>
  useAttachmentFlash((state) => (state.ids.includes(id) ? state.token : 0));

import { createChatScoped } from "./scope.mts";
import type { TurnId } from "#shared/domain/brand.mts";

// 되감기 시트 대상 턴 (M4-08): 사용자 메시지의 flag 버튼·Esc Esc로 엶
type RewindStore = {
  readonly target: TurnId | null;
  readonly open: (turnId: TurnId) => void;
  readonly close: () => void;
};

export const useRewindStore = createChatScoped<RewindStore>()((set) => ({
  target: null,
  open: (turnId) => set({ target: turnId }),
  close: () => set({ target: null }),
}));

import { useEffect } from "react";
import { useChatConfigStore } from "../../stores/chat-config.mts";
import { useChatStore } from "../../stores/chat.mts";

// 모드 전환 → 기록: 전체 허용으로 들어가면 켬(true), 나오면 끔(false), 그 밖은 기록 없음(null)
export const modeMarkOf = (before: string, after: string): boolean | null =>
  before === after ? null : after === "bypassPermissions" ? true : before === "bypassPermissions" ? false : null;

/**
 * 전체 허용 모드를 켜고 끌 때 대화에 기록 (목업 06-10b: 언제 켰는지 추적)
 * 모드는 설정 바·CLI 상태 어디서 바뀌든 대화 설정 스토어 하나로 모이므로 그 전환만 봄
 */
export const useModeMarks = (): void => {
  const chatConfigApi = useChatConfigStore.useApi();
  const chatApi = useChatStore.useApi();
  useEffect(
    () =>
      chatConfigApi.subscribe((state, previous) => {
        const on = modeMarkOf(previous.settings.permissionMode, state.settings.permissionMode);
        on !== null && chatApi.getState().dispatch({ type: "local.modeMark", on, at: Date.now() });
      }),
    [chatConfigApi, chatApi],
  );
};

import { useEffect, useState } from "react";
import { useChatStore } from "../../stores/chat.mts";
import { HOOK_LINE_IDLE, nextHookLineChangeIn, stepHookLine } from "./hook-lines.mts";

/**
 * 입력창 위 실행 중 hook 줄: 오래 도는 hook만, 한 번 보이면 잠시 유지
 * @returns 보일 글자, 없으면 null
 */
export const useHookLine = (): string | null => {
  const chatApi = useChatStore.useApi();
  const [state, setState] = useState(() => stepHookLine(HOOK_LINE_IDLE, chatApi.getState().hooks, Date.now()));
  // 실행 중 목록이 바뀌면 바로 다시 계산
  useEffect(
    () =>
      chatApi.subscribe((next, previous) => {
        next.hooks !== previous.hooks && setState((line) => stepHookLine(line, next.hooks, Date.now()));
      }),
    [chatApi],
  );
  // 임계를 넘기거나 유지가 끝나는 때에 한 번 (주기 타이머 없이)
  useEffect(() => {
    const wait = nextHookLineChangeIn(state, Date.now());
    const timer =
      wait === null
        ? null
        : setTimeout(() => setState((line) => stepHookLine(line, chatApi.getState().hooks, Date.now())), wait);
    return () => {
      timer !== null && clearTimeout(timer);
    };
  }, [state, chatApi]);
  return state.shown?.text ?? null;
};

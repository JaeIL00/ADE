import { useEffect } from "react";
import { create } from "zustand";
import type { WorkspaceClient } from "../../queries/fs.mts";
import { useChatStore } from "../../stores/chat.mts";

// 턴이 끝난 뒤에도 감시 이벤트가 늦게 올 수 있음 (감시 묶음 지연): 이만큼은 그 턴의 변경으로
const LATE_MS = 1_500;

/**
 * 이 턴 동안 바뀌었지만 Claude의 편집·작성 도구가 아닌 파일 (목업 14-03): 명령(npm install의 lock 파일·포매터·코드 생성) 등
 * "이 턴 되돌리기"는 편집·작성만 되돌리므로 이 파일들은 대상이 아님을 정직하게 (P5)
 * @param changed - 턴 동안 감시가 알린 경로, touched - 편집·작성 도구가 건드린 경로
 * @returns 정렬된 나머지 (Git 내부는 뺌)
 */
export const otherChangesOf = (changed: readonly string[], touched: readonly string[]): readonly string[] =>
  [...new Set(changed)]
    .filter((path) => !touched.includes(path) && path !== ".git" && !path.startsWith(".git/"))
    .sort();

// 턴 id → 그 턴 동안 감시가 알린 경로
export const useTurnChanges = create<{ readonly byTurn: Readonly<Record<string, readonly string[]>> }>(() => ({
  byTurn: {},
}));

// 지금 어느 턴에 붙일지: 진행 중인 턴, 아니면 방금 끝난 턴(늦게 온 이벤트)
const turnForChange = (endedAt: number | null, now: number): string | null => {
  const chat = useChatStore.getState();
  const last = chat.turns.at(-1);
  return last && (chat.running || (endedAt !== null && now - endedAt <= LATE_MS)) ? last.id : null;
};

/**
 * 감시 이벤트를 턴별로 모음 (작업 공간에 한 번)
 */
export const useTurnChangeRecorder = (client: WorkspaceClient): void => {
  useEffect(() => {
    const ended = { at: null as number | null };
    const offChat = useChatStore.subscribe((state, previous) => {
      previous.running && !state.running && (ended.at = Date.now());
      state.running && (ended.at = null);
    });
    const offFs = client.onEvent((event) => {
      const turnId = event.type === "fs.changed" ? turnForChange(ended.at, Date.now()) : null;
      turnId &&
        event.type === "fs.changed" &&
        useTurnChanges.setState((state) => ({
          byTurn: {
            ...state.byTurn,
            [turnId]: [...(state.byTurn[turnId] ?? []), ...event.changes.map((change) => change.path)],
          },
        }));
    });
    return () => {
      offChat();
      offFs();
      useTurnChanges.setState({ byTurn: {} });
    };
  }, [client]);
};

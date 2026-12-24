import { useEffect } from "react";
import { type WorkspaceScope, createChatScoped, useChatScope } from "../../stores/scope.mts";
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

type TurnChanges = Readonly<Record<string, readonly string[]>>;

// 이미 모은 경로마다 Set (같은 배열이면 다시 만들지 않음: 이벤트마다 전체를 다시 훑지 않게)
const seenOf = new WeakMap<readonly string[], Set<string>>();
const seenSet = (paths: readonly string[]): Set<string> => {
  const cached = seenOf.get(paths);
  const set = cached ?? new Set(paths);
  cached || seenOf.set(paths, set);
  return set;
};

/**
 * 턴의 변경 경로 기록: 중복 없이 덧붙이고, 대화에 남아 있는 턴만 둠 (지역 가변 누적, ADR 0002)
 * @param liveTurns - 지금 대화 창에 있는 턴 id (잘려 나간 턴의 기록은 버림)
 * @returns 바뀐 것이 없으면 같은 객체
 */
export const recordTurnChanges = (
  byTurn: TurnChanges,
  turnId: string,
  paths: readonly string[],
  liveTurns: readonly string[],
): TurnChanges => {
  const existing = byTurn[turnId] ?? [];
  const seen = seenSet(existing);
  const added = [...new Set(paths)].filter((path) => !seen.has(path));
  const live = new Set(liveTurns);
  const stale = Object.keys(byTurn).some((id) => !live.has(id));
  const next = added.length > 0 ? [...existing, ...added] : existing;
  // 새 배열의 Set은 이전 Set을 이어 씀 (복사 없이 추가만)
  added.length > 0 && seenOf.set(next, seen);
  // 옛 배열은 Set을 넘겨줬으므로 연결을 끊음 (옛 상태로 다시 불러도 그 배열 기준으로 새로 만듦)
  added.length > 0 && seenOf.delete(existing);
  added.forEach((path) => seen.add(path));
  return added.length === 0 && !stale
    ? byTurn
    : Object.fromEntries([
        ...Object.entries(byTurn).filter(([id]) => live.has(id) && id !== turnId),
        ...(live.has(turnId) ? [[turnId, next] as const] : []),
      ]);
};

// 턴 id → 그 턴 동안 감시가 알린 경로
export const useTurnChanges = createChatScoped<{ readonly byTurn: Readonly<Record<string, readonly string[]>> }>(
  () => ({
    byTurn: {},
  }),
);

// 지금 어느 턴에 붙일지: 진행 중인 턴, 아니면 방금 끝난 턴(늦게 온 이벤트)
const turnForChange = (endedAt: number | null, now: number, scope: WorkspaceScope): string | null => {
  const chat = useChatStore.of(scope).getState();
  const last = chat.turns.at(-1);
  return last && (chat.running || (endedAt !== null && now - endedAt <= LATE_MS)) ? last.id : null;
};

/**
 * 감시 이벤트를 턴별로 모음 (대화 탭마다 한 번)
 */
export const useTurnChangeRecorder = (client: WorkspaceClient): void => {
  const scope = useChatScope();
  const chatApi = useChatStore.useApi();
  const turnChangesApi = useTurnChanges.useApi();
  useEffect(() => {
    const ended = { at: null as number | null };
    const offChat = chatApi.subscribe((state, previous) => {
      previous.running && !state.running && (ended.at = Date.now());
      state.running && (ended.at = null);
    });
    const offFs = client.onEvent((event) => {
      const turnId = event.type === "fs.changed" ? turnForChange(ended.at, Date.now(), scope) : null;
      turnId &&
        event.type === "fs.changed" &&
        turnChangesApi.setState((state) => {
          const liveTurns = useChatStore
            .of(scope)
            .getState()
            .turns.map((turn) => turn.id);
          const byTurn = recordTurnChanges(
            state.byTurn,
            turnId,
            event.changes.map((change) => change.path),
            liveTurns,
          );
          return byTurn === state.byTurn ? state : { byTurn };
        });
    });
    return () => {
      offChat();
      offFs();
      turnChangesApi.setState({ byTurn: {} });
    };
  }, [client, scope, chatApi, turnChangesApi]);
};

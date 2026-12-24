import type { AgentEvent } from "#shared/domain/agent.mts";

// fs.watch에서 쓰는 부분 (테스트에서 대체)
export type WatchFn = (
  dir: string,
  listener: (eventType: string, filename: string | null) => void,
) => { readonly close: () => void } | null;

type SessionWatchDeps = {
  readonly watch: WatchFn;
  readonly emit: (event: AgentEvent) => void;
  readonly now?: () => number;
  // 앱이 마지막으로 활동한 뒤 이만큼 조용하면 그 뒤의 기록은 바깥(터미널 claude --resume 등)에서 온 것으로 봄
  readonly quietMs?: number;
  // 한 번 저장에 여러 번 오는 변경 알림을 묶음
  readonly debounceMs?: number;
};

const SESSION_FILE = /^([0-9a-zA-Z-]+)\.jsonl$/;

/**
 * 대화 기록 감시 (목업 10-12): 같은 JSONL을 CLI와 공유하므로 바깥에서 이어간 대화를 알아챔
 * 앱 자신의 기록(턴 진행 중·직후)은 external false — 목록만 새로 고침
 */
export const createSessionWatch = ({
  watch,
  emit,
  now = Date.now,
  quietMs = 3_000,
  debounceMs = 300,
}: SessionWatchDeps) => {
  const state: {
    dir: string | null;
    watcher: { readonly close: () => void } | null;
    lastOwn: number;
    ownSession: string | null;
  } = { dir: null, watcher: null, lastOwn: Number.NEGATIVE_INFINITY, ownSession: null };
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  const changed = (sessionId: string): void => {
    const external = sessionId !== state.ownSession || now() - state.lastOwn > quietMs;
    emit({ type: "sessions.changed", sessionId, external });
  };
  const onFile = (filename: string | null): void => {
    const sessionId = filename?.match(SESSION_FILE)?.[1];
    sessionId && clearTimeout(timers.get(sessionId));
    sessionId &&
      timers.set(
        sessionId,
        setTimeout(() => {
          timers.delete(sessionId);
          changed(sessionId);
        }, debounceMs),
      );
  };

  return {
    // 프로젝트의 기록 폴더 감시 (바뀌면 이전 감시는 닫음, 폴더가 아직 없으면 다음 호출에 다시 시도)
    watchDir: (dir: string): void => {
      const same = state.dir === dir && state.watcher !== null;
      !same && state.watcher?.close();
      !same && (state.watcher = watch(dir, (_type, filename) => onFile(filename)));
      !same && (state.dir = state.watcher ? dir : null);
    },
    // 앱의 대화가 활동함 (스트림 이벤트마다): 이 세션의 기록은 한동안 앱 자신의 것
    own: (sessionId: string | null): void => {
      state.lastOwn = now();
      sessionId && (state.ownSession = sessionId);
    },
    dispose: (): void => {
      state.watcher?.close();
      timers.forEach((timer) => clearTimeout(timer));
    },
  };
};

import { join } from "node:path";
import type { AgentEvent } from "#shared/domain/agent.mts";

// fs.watch에서 쓰는 부분 (테스트에서 대체)
export type WatchFn = (
  dir: string,
  listener: (eventType: string, filename: string | null) => void,
) => { readonly close: () => void } | null;

// 파일 from 바이트 뒤에 붙은 내용 (read-tail의 readAppended, 테스트에서 대체)
export type ReadAppendedFn = (
  path: string,
  from: number | null,
) => Promise<{ readonly size: number; readonly text: string } | null>;

type SessionWatchDeps = {
  readonly watch: WatchFn;
  readonly readAppended: ReadAppendedFn;
  readonly emit: (event: AgentEvent) => void;
  readonly now?: () => number;
  // 앱이 마지막으로 활동한 뒤 이만큼 조용하면 그 뒤의 기록은 바깥(터미널 claude --resume 등)에서 온 것으로 봄
  readonly quietMs?: number;
  // 한 번 저장에 여러 번 오는 변경 알림을 묶음
  readonly debounceMs?: number;
};

const SESSION_FILE = /^([0-9a-zA-Z-]+)\.jsonl$/;

// 대화 줄: 바깥에서 이어가면 반드시 붙음. last-prompt·cost-state·ai-title 등은 앱의 CLI가 끝날 때도 붙이는 메타데이터
const CONVERSATION_TYPES = new Set<unknown>(["user", "assistant"]);

// 기록 한 줄의 종류 (깨진 줄은 null)
const lineType = (line: string): unknown => {
  try {
    return (JSON.parse(line) as { readonly type?: unknown }).type;
  } catch {
    return null;
  }
};

// 완성된 줄만 (쓰는 중인 마지막 줄은 다음 알림에서 읽음)
const completeLines = (text: string): string => text.slice(0, text.lastIndexOf("\n") + 1);

/**
 * 대화 기록 감시 (목업 10-12): 같은 JSONL을 CLI와 공유하므로 바깥에서 이어간 대화를 알아챔
 * 앱 자신의 기록(턴 진행 중·직후)과 메타데이터 줄만 붙은 변경(CLI 종료 등)은 external false — 목록만 새로 고침
 */
export const createSessionWatch = ({
  watch,
  readAppended,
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
  // 세션 기록마다 읽은 데까지의 바이트 (새로 붙은 줄만 봄)
  const sizes = new Map<string, number>();

  const changed = async (sessionId: string): Promise<void> => {
    const quiet = sessionId !== state.ownSession || now() - state.lastOwn > quietMs;
    const from = sizes.get(sessionId) ?? null;
    const read = state.dir ? await readAppended(join(state.dir, `${sessionId}.jsonl`), from).catch(() => null) : null;
    // 처음 보거나 파일이 줄었으면 붙은 줄을 알 수 없어 시간 기준만
    const known = from !== null && read !== null && read.size >= from;
    const lines = known ? completeLines(read.text) : "";
    const conversation = !known || lines.split("\n").some((line) => CONVERSATION_TYPES.has(lineType(line)));
    read && sizes.set(sessionId, known ? from + Buffer.byteLength(lines) : read.size);
    emit({ type: "sessions.changed", sessionId, external: quiet && conversation });
  };
  const onFile = (filename: string | null): void => {
    const sessionId = filename?.match(SESSION_FILE)?.[1];
    sessionId && clearTimeout(timers.get(sessionId));
    sessionId &&
      timers.set(
        sessionId,
        setTimeout(() => {
          timers.delete(sessionId);
          void changed(sessionId);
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

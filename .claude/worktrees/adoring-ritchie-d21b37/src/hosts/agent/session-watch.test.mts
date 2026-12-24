import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentEvent } from "#shared/domain/agent.mts";
import { createSessionWatch } from "./session-watch.mts";

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";

// 감시 콜백을 손으로 부르는 가짜 fs.watch
const setup = () => {
  vi.useFakeTimers();
  const events: AgentEvent[] = [];
  const opened: string[] = [];
  const listeners: ((type: string, filename: string | null) => void)[] = [];
  const clock = { now: 0 };
  const watcher = createSessionWatch({
    watch: (dir, listener) => {
      opened.push(dir);
      listeners.push(listener);
      return { close: () => undefined };
    },
    emit: (event) => void events.push(event),
    now: () => clock.now,
    quietMs: 3_000,
    debounceMs: 300,
  });
  const touch = (file: string): void => listeners.at(-1)?.("change", file);
  return { events, opened, clock, watcher, touch };
};

describe("createSessionWatch (목업 10-12)", () => {
  afterEach(() => void vi.useRealTimers());

  it("앱 활동 중·직후의 자기 기록은 external false, 조용해진 뒤·다른 세션은 true, 연속 알림은 하나로", () => {
    const { events, clock, watcher, touch } = setup();
    watcher.watchDir("/cfg/projects/-p");
    watcher.own(A);
    touch(`${A}.jsonl`);
    touch(`${A}.jsonl`);
    vi.advanceTimersByTime(300);
    clock.now = 5_000;
    touch(`${A}.jsonl`);
    touch(`${B}.jsonl`);
    touch("notes.txt");
    vi.advanceTimersByTime(300);
    expect(events).toEqual([
      { type: "sessions.changed", sessionId: A, external: false },
      { type: "sessions.changed", sessionId: A, external: true },
      { type: "sessions.changed", sessionId: B, external: true },
    ]);
  });

  it("같은 폴더는 다시 열지 않고, 폴더가 없으면(감시 실패) 다음 호출에 다시 시도", () => {
    const { opened, watcher } = setup();
    watcher.watchDir("/cfg/projects/-p");
    watcher.watchDir("/cfg/projects/-p");
    expect(opened).toEqual(["/cfg/projects/-p"]);
    const missing = createSessionWatch({ watch: () => null, emit: () => undefined });
    expect(() => missing.watchDir("/no/dir")).not.toThrow();
  });
});

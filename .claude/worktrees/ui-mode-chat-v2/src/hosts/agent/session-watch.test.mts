import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentEvent } from "#shared/domain/agent.mts";
import { createSessionWatch } from "./session-watch.mts";

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";

// 감시 콜백을 손으로 부르는 가짜 fs.watch, 기록 파일은 메모리 (경로 → 내용)
const setup = () => {
  vi.useFakeTimers();
  const events: AgentEvent[] = [];
  const files = new Map<string, string>();
  const opened: string[] = [];
  const listeners: ((type: string, filename: string | null) => void)[] = [];
  const clock = { now: 0 };
  const watcher = createSessionWatch({
    watch: (dir, listener) => {
      opened.push(dir);
      listeners.push(listener);
      return { close: () => undefined };
    },
    readAppended: async (path, from) => {
      const content = files.get(path);
      const bytes = content === undefined ? null : Buffer.from(content);
      return bytes && { size: bytes.length, text: from === null ? "" : bytes.subarray(from).toString("utf8") };
    },
    emit: (event) => void events.push(event),
    now: () => clock.now,
    quietMs: 3_000,
    debounceMs: 300,
  });
  const touch = (file: string): void => listeners.at(-1)?.("change", file);
  // 기록에 줄을 붙이고 변경 알림
  const append = (sessionId: string, text: string): void => {
    const path = `/cfg/projects/-p/${sessionId}.jsonl`;
    files.set(path, (files.get(path) ?? "") + text);
    touch(`${sessionId}.jsonl`);
  };
  return { events, opened, clock, watcher, touch, append };
};

describe("createSessionWatch (목업 10-12)", () => {
  afterEach(() => void vi.useRealTimers());

  it("앱 활동 중·직후의 자기 기록은 external false, 조용해진 뒤·다른 세션은 true, 연속 알림은 하나로", async () => {
    const { events, clock, watcher, touch } = setup();
    watcher.watchDir("/cfg/projects/-p");
    watcher.own(A);
    touch(`${A}.jsonl`);
    touch(`${A}.jsonl`);
    await vi.advanceTimersByTimeAsync(300);
    clock.now = 5_000;
    touch(`${A}.jsonl`);
    touch(`${B}.jsonl`);
    touch("notes.txt");
    await vi.advanceTimersByTimeAsync(300);
    expect(events).toEqual([
      { type: "sessions.changed", sessionId: A, external: false },
      { type: "sessions.changed", sessionId: A, external: true },
      { type: "sessions.changed", sessionId: B, external: true },
    ]);
  });

  it("조용해진 뒤 메타데이터 줄만 붙으면(CLI 종료) false, 대화 줄이 붙으면 true", async () => {
    const { events, clock, watcher, append } = setup();
    watcher.watchDir("/cfg/projects/-p");
    watcher.own(A);
    append(A, '{"type":"user","message":{"content":"안녕"}}\n');
    await vi.advanceTimersByTimeAsync(300);
    clock.now = 600_000;
    append(A, '{"type":"last-prompt"}\n{"type":"cost-state"}\n');
    await vi.advanceTimersByTimeAsync(300);
    // 쓰는 중인 줄은 다음 알림에서 완성된 뒤 판단
    append(A, '{"type":"assis');
    await vi.advanceTimersByTimeAsync(300);
    append(A, 'tant"}\n');
    await vi.advanceTimersByTimeAsync(300);
    expect(events.map((event) => event.type === "sessions.changed" && event.external)).toEqual([
      false,
      false,
      false,
      true,
    ]);
  });

  it("같은 폴더는 다시 열지 않고, 폴더가 없으면(감시 실패) 다음 호출에 다시 시도", () => {
    const { opened, watcher } = setup();
    watcher.watchDir("/cfg/projects/-p");
    watcher.watchDir("/cfg/projects/-p");
    expect(opened).toEqual(["/cfg/projects/-p"]);
    const missing = createSessionWatch({ watch: () => null, readAppended: async () => null, emit: () => undefined });
    expect(() => missing.watchDir("/no/dir")).not.toThrow();
  });
});

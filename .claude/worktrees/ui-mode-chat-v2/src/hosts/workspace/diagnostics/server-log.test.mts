import { describe, expect, it } from "vitest";
import { appendLines, createServerLog, exitLineOf, spawnLineOf, splitChunk, stampOf } from "./server-log.mts";

const AT = new Date(2026, 9, 20, 9, 5, 7, 42);

describe("server-log", () => {
  it("시각은 로컬 시:분:초.밀리초", () => {
    expect(stampOf(AT)).toBe("09:05:07.042");
  });

  it("넘치면 오래된 줄부터 버리고 버린 수를 누적", () => {
    const first = appendLines({ lines: ["a", "b"], dropped: 0 }, ["c", "d"], 3);
    expect(first).toEqual({ lines: ["b", "c", "d"], dropped: 1 });
    expect(appendLines(first, ["e"], 3)).toEqual({ lines: ["c", "d", "e"], dropped: 2 });
  });

  it("stderr 조각은 줄 단위로 나누고 끝나지 않은 줄은 남김", () => {
    expect(splitChunk("", "one\r\ntwo\nthr")).toEqual({ lines: ["one", "two"], rest: "thr" });
    expect(splitChunk("thr", "ee\n\n")).toEqual({ lines: ["three"], rest: "" });
  });

  it("stderr를 줄로 모으고 종료 때 남은 조각까지 기록", () => {
    const log = createServerLog(10, () => AT);
    log.stderr("panic: out of");
    expect(log.snapshot().lines).toEqual([]);
    log.stderr(" memory\ngoroutine 1");
    log.flush();
    expect(log.snapshot().lines).toEqual([
      "09:05:07.042 [stderr] panic: out of memory",
      "09:05:07.042 [stderr] goroutine 1",
    ]);
  });

  it("여러 줄 write는 나눠 기록, 상한을 넘으면 dropped", () => {
    const log = createServerLog(2, () => AT);
    log.write("info", "a\nb\n\nc");
    expect(log.snapshot()).toEqual({ lines: ["09:05:07.042 [info] b", "09:05:07.042 [info] c"], dropped: 1 });
    log.clear();
    expect(log.snapshot()).toEqual({ lines: [], dropped: 0 });
  });

  it("아주 긴 줄은 잘라 보관", () => {
    const log = createServerLog(10, () => AT);
    log.write("log", "x".repeat(5_000));
    expect(log.snapshot().lines[0]?.length).toBeLessThan(2_100);
    expect(log.snapshot().lines[0]?.endsWith("…")).toBe(true);
  });

  it("실행·종료 줄", () => {
    expect(spawnLineOf({ command: "/app/tsc", args: ["--lsp", "--stdio"] }, 42)).toBe(
      "실행 /app/tsc --lsp --stdio (PID 42)",
    );
    expect(exitLineOf(134, null, false)).toBe("예기치 않게 종료 (종료 코드 134)");
    expect(exitLineOf(null, "SIGKILL", false)).toBe("예기치 않게 종료 (신호 SIGKILL)");
    expect(exitLineOf(0, null, true)).toBe("종료 (종료 코드 0)");
  });
});

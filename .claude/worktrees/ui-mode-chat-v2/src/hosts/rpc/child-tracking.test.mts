import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { scanChildren, trackChild } from "./child-tracking.mts";

describe("trackChild", () => {
  it("자식 PID를 시작·종료 때 보고 (Host가 죽어도 Main이 정리하게)", () => {
    const report = vi.fn();
    const child = Object.assign(new EventEmitter(), { pid: 4321 });
    trackChild(child, report);
    expect(report).toHaveBeenCalledWith({ type: "child-spawned", pid: 4321 });
    child.emit("exit", 0);
    expect(report).toHaveBeenLastCalledWith({ type: "child-exited", pid: 4321 });
  });

  it("실행에 실패해 PID가 없으면 보고하지 않음", () => {
    const report = vi.fn();
    trackChild(Object.assign(new EventEmitter(), { pid: undefined }), report);
    expect(report).not.toHaveBeenCalled();
  });
});

describe("scanChildren", () => {
  it("직접 띄우지 않은 자식(SDK가 띄운 claude CLI)도 목록 차이로 보고", async () => {
    const lists = [[10, 11], [11, 12], []];
    const reports: unknown[] = [];
    const scan = scanChildren(
      async () => lists.shift() ?? [],
      (message) => void reports.push(message),
    );
    await scan();
    await scan();
    await scan();
    expect(reports).toEqual([
      { type: "child-spawned", pid: 10 },
      { type: "child-spawned", pid: 11 },
      { type: "child-exited", pid: 10 },
      { type: "child-spawned", pid: 12 },
      { type: "child-exited", pid: 11 },
      { type: "child-exited", pid: 12 },
    ]);
  });

  it("목록을 읽지 못하면 그 회차는 건너뜀 (모두 끝난 것으로 보지 않음)", async () => {
    const reports: unknown[] = [];
    const results: (readonly number[] | null)[] = [[10], null, [10]];
    const scan = scanChildren(
      async () => results.shift() ?? null,
      (message) => void reports.push(message),
    );
    await scan();
    await scan();
    await scan();
    expect(reports).toEqual([{ type: "child-spawned", pid: 10 }]);
  });
});

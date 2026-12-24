import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { trackChild } from "./child-tracking.mts";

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

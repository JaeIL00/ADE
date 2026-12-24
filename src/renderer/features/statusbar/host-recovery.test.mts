import { describe, expect, it } from "vitest";
import { applyHostEvent } from "./host-recovery.mts";

describe("applyHostEvent (재시작을 멈춘 Host 목록)", () => {
  it("재시작하지 않는 크래시면 추가, 다시 띄우는 크래시는 그대로", () => {
    const once = applyHostEvent(new Set(), {
      type: "host.crashed",
      host: "agent",
      workspaceId: "main",
      exitCode: 1,
      restarting: true,
    });
    expect([...once]).toEqual([]);
    const stopped = applyHostEvent(once, {
      type: "host.crashed",
      host: "agent",
      workspaceId: "main",
      exitCode: 1,
      restarting: false,
    });
    expect([...stopped]).toEqual(["agent"]);
  });

  it("다시 시작하면 제거", () => {
    const stopped = new Set(["agent", "pty"] as const);
    expect([...applyHostEvent(stopped, { type: "host.restarted", host: "agent", workspaceId: "main" })]).toEqual([
      "pty",
    ]);
  });

  it("관계없는 이벤트는 같은 참조 (다시 그리지 않음)", () => {
    const stopped = new Set(["agent"] as const);
    expect(applyHostEvent(stopped, { type: "window.focusChanged", focused: true })).toBe(stopped);
  });
});

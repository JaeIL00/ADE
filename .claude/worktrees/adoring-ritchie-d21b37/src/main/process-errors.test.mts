import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { describeError, installProcessErrorHandlers } from "./process-errors.mts";

describe("describeError", () => {
  it("Error는 스택, 그 밖의 값은 문자열로", () => {
    const error = new Error("boom");
    expect(describeError(error)).toContain("boom");
    expect(describeError(error)).toContain("process-errors.test");
    expect(describeError("plain")).toBe("plain");
    expect(describeError({ code: 1 })).toBe('{"code":1}');
  });
});

describe("installProcessErrorHandlers", () => {
  const setup = () => {
    const target = new EventEmitter();
    const log = vi.fn();
    const notify = vi.fn();
    const clock = { now: 0 };
    installProcessErrorHandlers({ target, log, notify, now: () => clock.now });
    return { target, log, notify, clock };
  };

  it("잡히지 않은 예외는 기록하고 사용자에게 알림 (1분에 한 번까지)", () => {
    const { target, log, notify, clock } = setup();
    target.emit("uncaughtException", new Error("first"));
    target.emit("uncaughtException", new Error("second"));
    expect(log).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenCalledTimes(1);
    clock.now = 60_001;
    target.emit("uncaughtException", new Error("third"));
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it("처리되지 않은 Promise 거부는 기록만", () => {
    const { target, log, notify } = setup();
    target.emit("unhandledRejection", new Error("rejected"));
    expect(log).toHaveBeenCalledWith("error", expect.stringContaining("rejected"));
    expect(notify).not.toHaveBeenCalled();
  });
});

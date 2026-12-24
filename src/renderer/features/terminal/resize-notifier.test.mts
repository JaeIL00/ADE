import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createResizeNotifier } from "./resize-notifier.mts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

// 스플리터를 끄는 동안 프레임마다 pty.resize를 보내면 셸이 그때마다 다시 그림 (감사 15번)
describe("createResizeNotifier", () => {
  it("연속 변화는 멈춘 뒤 마지막 크기로 한 번만 알림", () => {
    const sent: string[] = [];
    const notifier = createResizeNotifier((cols, rows) => void sent.push(`${cols}x${rows}`), 80);
    notifier.notify(80, 24);
    vi.advanceTimersByTime(40);
    notifier.notify(90, 24);
    vi.advanceTimersByTime(40);
    notifier.notify(100, 30);
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(80);
    expect(sent).toEqual(["100x30"]);
  });

  it("행·열이 그대로면 다시 알리지 않고, 달라지면 알림", () => {
    const sent: string[] = [];
    const notifier = createResizeNotifier((cols, rows) => void sent.push(`${cols}x${rows}`), 80);
    notifier.notify(80, 24);
    vi.advanceTimersByTime(80);
    notifier.notify(80, 24);
    vi.advanceTimersByTime(80);
    expect(sent).toEqual(["80x24"]);
    notifier.notify(80, 25);
    vi.advanceTimersByTime(80);
    expect(sent).toEqual(["80x24", "80x25"]);
  });

  it("정리한 뒤에는 대기 중이던 알림을 보내지 않음", () => {
    const sent: string[] = [];
    const notifier = createResizeNotifier((cols, rows) => void sent.push(`${cols}x${rows}`), 80);
    notifier.notify(80, 24);
    notifier.dispose();
    vi.advanceTimersByTime(200);
    expect(sent).toEqual([]);
  });
});

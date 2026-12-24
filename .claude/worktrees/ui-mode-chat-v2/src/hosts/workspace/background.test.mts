import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBackgroundMode } from "./background.mts";

const deps = () => ({
  pauseWatcher: vi.fn(async () => undefined),
  resumeWatcher: vi.fn(async () => undefined),
  rescan: vi.fn(),
  gitTick: vi.fn(),
  stopTs: vi.fn(async () => undefined),
  startTs: vi.fn(async () => undefined),
});

describe("createBackgroundMode", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("숨기면 감시를 멈추고 30초마다 Git, 2분 뒤 TS 서버 종료", async () => {
    const d = deps();
    const mode = createBackgroundMode(d);
    await mode.setVisible(false);
    expect(d.pauseWatcher).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(d.gitTick).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(90_000);
    expect(d.stopTs).toHaveBeenCalledTimes(1);
  });

  it("다시 보이면 감시 재개·전체 다시 확인, TS를 껐으면 다시 시작", async () => {
    const d = deps();
    const mode = createBackgroundMode(d);
    await mode.setVisible(false);
    await vi.advanceTimersByTimeAsync(120_000);
    await mode.setVisible(true);
    expect(d.resumeWatcher).toHaveBeenCalledTimes(1);
    expect(d.rescan).toHaveBeenCalledTimes(1);
    expect(d.startTs).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(d.gitTick).toHaveBeenCalledTimes(4);
  });

  it("2분 안에 돌아오면 TS 서버는 그대로", async () => {
    const d = deps();
    const mode = createBackgroundMode(d);
    await mode.setVisible(false);
    await vi.advanceTimersByTimeAsync(60_000);
    await mode.setVisible(true);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(d.stopTs).not.toHaveBeenCalled();
    expect(d.startTs).not.toHaveBeenCalled();
  });

  it("숨기는 도중(감시 멈춤 대기) 다시 보이면 뒤 타이머를 걸지 않음 (빠른 ⌃Tab 왕복)", async () => {
    const d = deps();
    const paused: { release: () => void } = { release: () => undefined };
    d.pauseWatcher.mockImplementationOnce(
      () => new Promise<undefined>((resolve) => (paused.release = () => resolve(undefined))),
    );
    const mode = createBackgroundMode(d);
    const hiding = mode.setVisible(false);
    const showing = mode.setVisible(true);
    await vi.waitFor(() => expect(d.pauseWatcher).toHaveBeenCalled());
    paused.release();
    await Promise.all([hiding, showing]);
    expect(mode.visible()).toBe(true);
    // 감시는 멈춘 뒤 다시 켜져 있어야 함 (멈춤 → 재개 순서)
    expect(d.resumeWatcher).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(d.gitTick).not.toHaveBeenCalled();
    expect(d.stopTs).not.toHaveBeenCalled();
  });

  it("같은 값이면 아무것도 안 함", async () => {
    const d = deps();
    await createBackgroundMode(d).setVisible(true);
    expect(d.resumeWatcher).not.toHaveBeenCalled();
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { startPick } from "./pick-core.mts";

vi.mock("./pick-core.mts", () => ({ startPick: vi.fn(() => ({ stop: vi.fn() })) }));

// 같은 문서(DOM 이벤트 공유)에 격리 공간마다 스크립트를 한 번씩 넣음
const doc = new EventTarget();
const inject = async (token: string, previous: string | null, top = true): Promise<void> => {
  const win: { top: unknown } = { top: null };
  win.top = top ? win : {};
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("__adePick", () => undefined);
  vi.stubGlobal("__adePickToken", token);
  vi.stubGlobal("__adePickPrevious", previous);
  vi.stubGlobal("__adePickControl", undefined);
  vi.resetModules();
  await import("./pick-inject.mts");
};
const stopOf = (index: number) => vi.mocked(startPick).mock.results[index]?.value.stop;

describe("CDP 주입 선택 스크립트", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.mocked(startPick).mockClear();
  });

  it("iframe에서는 시작하지 않음", async () => {
    await inject("A", null, false);
    expect(startPick).not.toHaveBeenCalled();
    expect((globalThis as { __adePickControl?: unknown }).__adePickControl).toBeUndefined();
  });

  it("이전 토큰을 가진 새 스크립트만 이전 것을 멈춤 (페이지가 쏜 이벤트·남의 토큰은 무시)", async () => {
    await inject("A", null);
    expect((globalThis as { __adePickControl?: unknown }).__adePickControl).toBe(
      vi.mocked(startPick).mock.results[0]?.value,
    );
    doc.dispatchEvent(new Event("ade-pick-takeover"));
    doc.dispatchEvent(new Event("ade-pick-takeover:B"));
    await inject("C", "B");
    expect(stopOf(0)).not.toHaveBeenCalled();
    await inject("D", "A");
    expect(stopOf(0)).toHaveBeenCalledTimes(1);
    expect(stopOf(1)).not.toHaveBeenCalled();
  });
});

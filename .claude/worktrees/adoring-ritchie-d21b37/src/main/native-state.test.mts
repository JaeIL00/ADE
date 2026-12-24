import { EventEmitter } from "node:events";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppSettings } from "#shared/domain/config.mts";

const system = vi.hoisted(() => ({
  accent: "ff8800cc",
  callbacks: new Map<number, () => void>(),
  unsubscribed: [] as number[],
}));

vi.mock("electron", () => ({
  nativeTheme: { themeSource: "system" },
  systemPreferences: {
    getAccentColor: () => system.accent,
    subscribeNotification: (_name: string, callback: () => void) => {
      const id = system.callbacks.size + 1;
      system.callbacks.set(id, callback);
      return id;
    },
    unsubscribeNotification: (id: number) => void system.unsubscribed.push(id),
  },
}));

const { accentColorOf, watchNativeState } = await import("./native-state.mts");

const appearance = (useSystemAccent: boolean): AppSettings["appearance"] =>
  ({ useSystemAccent, theme: "system", material: "sidebar" }) as unknown as AppSettings["appearance"];

beforeEach(() => {
  system.accent = "ff8800cc";
});

describe("accentColorOf", () => {
  it("RRGGBBAA를 #RRGGBB로 (알파는 버림)", () => {
    expect(accentColorOf(appearance(true))).toBe("#ff8800");
  });

  it("시스템 강조 색을 쓰지 않으면 null", () => {
    expect(accentColorOf(appearance(false))).toBeNull();
  });

  it("형식이 다르면 null", () => {
    system.accent = "zz";
    expect(accentColorOf(appearance(true))).toBeNull();
  });
});

describe("watchNativeState", () => {
  it("포커스·강조 색 변화를 보내고, 해제하면 리스너를 모두 뗌", () => {
    const win = new EventEmitter();
    const send = vi.fn();
    const stop = watchNativeState(win as never, () => appearance(true), send);

    win.emit("focus");
    win.emit("blur");
    [...system.callbacks.values()].at(-1)?.();
    expect(send.mock.calls.map(([event]) => event)).toEqual([
      { type: "window.focusChanged", focused: true },
      { type: "window.focusChanged", focused: false },
      { type: "native.accentChanged", color: "#ff8800" },
    ]);

    stop();
    expect(win.listenerCount("focus") + win.listenerCount("blur")).toBe(0);
    expect(system.unsubscribed).toEqual([system.callbacks.size]);
  });
});

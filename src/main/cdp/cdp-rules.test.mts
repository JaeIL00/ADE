import { describe, expect, it } from "vitest";
import {
  type CdpPage,
  cdpParamsOf,
  cropBox,
  debuggerUrlAllowed,
  isElectronVersion,
  loopbackDebuggerUrl,
  pagesOf,
  reconnectPage,
} from "./cdp-rules.mts";

const page = (id: string, url: string): CdpPage => ({
  id,
  title: id,
  url,
  webSocketDebuggerUrl: `ws://127.0.0.1:9222/devtools/page/${id}`,
});

describe("CDP 규칙", () => {
  it("다른 호스트·포트의 디버거 주소는 거부", () => {
    expect(debuggerUrlAllowed("ws://127.0.0.1:9222/devtools/page/A", 9222)).toBe(true);
    expect(debuggerUrlAllowed("ws://localhost:9222/devtools/page/A", 9222)).toBe(true);
    expect(debuggerUrlAllowed("ws://10.0.0.5:9222/devtools/page/A", 9222)).toBe(false);
    expect(debuggerUrlAllowed("ws://127.0.0.1:9333/devtools/page/A", 9222)).toBe(false);
    expect(debuggerUrlAllowed("wss://127.0.0.1:9222/devtools/page/A", 9222)).toBe(false);
    expect(debuggerUrlAllowed("garbage", 9222)).toBe(false);
  });

  it("붙는 주소는 호스트만 127.0.0.1로", () => {
    expect(loopbackDebuggerUrl("ws://localhost:9222/devtools/page/A")).toBe("ws://127.0.0.1:9222/devtools/page/A");
    expect(loopbackDebuggerUrl("ws://127.0.0.1:9222/devtools/page/A?x=1")).toBe(
      "ws://127.0.0.1:9222/devtools/page/A?x=1",
    );
  });

  it("Electron은 User-Agent로", () => {
    expect(isElectronVersion({ Browser: "Chrome/156", "User-Agent": "… Electron/45.0.0 …" })).toBe(true);
    expect(isElectronVersion({ Browser: "Chrome/156", "User-Agent": "… Chrome/156 Safari" })).toBe(false);
    expect(isElectronVersion(null)).toBe(false);
  });

  it("재연결은 같은 화면 주소의 page", () => {
    const pages = [page("a", "http://localhost:5173/#/settings"), page("b", "http://localhost:5173/")];
    expect(reconnectPage(pages, "http://localhost:5173/")?.id).toBe("b");
    expect(reconnectPage(pages, "http://other/")?.id).toBe("a");
    expect(reconnectPage([page("c", "http://localhost:5173/x?v=2")], "http://localhost:5173/x?v=1")?.id).toBe("c");
    expect(reconnectPage(pages, null)?.id).toBe("a");
    expect(reconnectPage([], "http://localhost:5173/")).toBeNull();
  });

  it("Retina 2배 이미지에서 자르기 (Review Focus 3)", () =>
    expect(
      cropBox({ x: 10, y: 20, width: 100, height: 40 }, { width: 3840, height: 2096 }, { width: 1920, height: 1048 }),
    ).toEqual({ x: 20, y: 40, width: 200, height: 80 }));

  it("화면 밖으로 나간 부분은 잘라 냄", () => {
    expect(
      cropBox({ x: 1900, y: 0, width: 100, height: 10 }, { width: 1920, height: 1048 }, { width: 1920, height: 1048 }),
    ).toEqual({ x: 1900, y: 0, width: 20, height: 10 });
    expect(
      cropBox({ x: -10, y: -5, width: 30, height: 10 }, { width: 1920, height: 1048 }, { width: 1920, height: 1048 }),
    ).toEqual({ x: 0, y: 0, width: 20, height: 5 });
  });

  it("devtools:// 와 page 아닌 대상, 모양이 틀린 항목은 뺌", () => {
    expect(
      pagesOf([
        { type: "page", id: "1", title: "t", url: "devtools://x", webSocketDebuggerUrl: "ws://…" },
        { type: "worker" },
        { type: "page", id: "2" },
      ]),
    ).toEqual([]);
    expect(pagesOf([{ ...page("a", "http://localhost:5173/"), type: "page", extra: 1 }])).toEqual([
      page("a", "http://localhost:5173/"),
    ]);
    expect(pagesOf({ not: "a list" })).toEqual([]);
  });

  it("입력 → CDP 명령", () => {
    expect(
      cdpParamsOf({
        kind: "mouse",
        type: "mousePressed",
        x: 1,
        y: 2,
        button: "left",
        buttons: 1,
        clickCount: 1,
        modifiers: 0,
      }),
    ).toEqual({
      method: "Input.dispatchMouseEvent",
      params: { type: "mousePressed", x: 1, y: 2, button: "left", buttons: 1, clickCount: 1, modifiers: 0 },
    });
    expect(cdpParamsOf({ kind: "wheel", x: 1, y: 2, deltaX: 0, deltaY: 120, modifiers: 0 })).toEqual({
      method: "Input.dispatchMouseEvent",
      params: { type: "mouseWheel", x: 1, y: 2, deltaX: 0, deltaY: 120, modifiers: 0 },
    });
    expect(
      cdpParamsOf({
        kind: "key",
        type: "keyDown",
        key: "a",
        code: "KeyA",
        keyCode: 65,
        text: "",
        modifiers: 4,
        commands: ["selectAll"],
      }),
    ).toEqual({
      method: "Input.dispatchKeyEvent",
      params: {
        type: "keyDown",
        key: "a",
        code: "KeyA",
        windowsVirtualKeyCode: 65,
        text: "",
        modifiers: 4,
        commands: ["selectAll"],
      },
    });
    expect(cdpParamsOf({ kind: "text", text: "한글" })).toEqual({
      method: "Input.insertText",
      params: { text: "한글" },
    });
    expect(cdpParamsOf({ kind: "ime", text: "하", selectionStart: 1, selectionEnd: 1 })).toEqual({
      method: "Input.imeSetComposition",
      params: { text: "하", selectionStart: 1, selectionEnd: 1 },
    });
  });
});

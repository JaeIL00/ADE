import { EventEmitter } from "node:events";
import type { Session, WebContents } from "electron";
import { describe, expect, it, vi } from "vitest";
import {
  captureAllowed,
  hardenPreviewAttach,
  hardenPreviewGuest,
  hardenPreviewSession,
  previewAttachAllowed,
  previewWebPreferences,
} from "./preview.mts";

// 가짜 WebContents: 이벤트 + 새 창 핸들러 기록
const fakeContents = () => {
  const handlers: { open: ((details: { url: string }) => unknown) | null } = { open: null };
  const contents = Object.assign(new EventEmitter(), {
    setWindowOpenHandler: (handler: (details: { url: string }) => unknown) => {
      handlers.open = handler;
    },
  });
  return { contents, asWebContents: contents as unknown as WebContents, handlers };
};

// 가짜 Electron 이벤트 (이동 이벤트는 url을 담음)
const fakeEvent = (url = "") => {
  const event = { url, defaultPrevented: false, preventDefault: () => (event.defaultPrevented = true) };
  return event;
};

describe("previewWebPreferences", () => {
  it("프리뷰 preload·격리·고정 저장 공간", () => {
    expect(previewWebPreferences("/app/preview.cjs")).toMatchObject({
      preload: "/app/preview.cjs",
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      partition: "persist:ade-preview",
    });
  });
});

describe("previewAttachAllowed", () => {
  it("루프백 http만 붙일 수 있다", () => {
    expect(previewAttachAllowed("http://localhost:5173/")).toBe(true);
    expect(previewAttachAllowed("app://bundle/index.html")).toBe(false);
    expect(previewAttachAllowed("https://evil.example/")).toBe(false);
  });
});

describe("hardenPreviewAttach", () => {
  it("렌더러가 넘긴 preload·nodeIntegration을 덮어쓴다", () => {
    const fake = fakeContents();
    hardenPreviewAttach(fake.asWebContents, "/app/preview.cjs");
    const event = fakeEvent();
    const webPreferences: Record<string, unknown> = { preload: "/evil.js", nodeIntegration: true, plugins: true };
    fake.contents.emit("will-attach-webview", event, webPreferences, { src: "http://localhost:5173/" });
    expect(webPreferences).toEqual(previewWebPreferences("/app/preview.cjs"));
    expect(event.defaultPrevented).toBe(false);
  });

  it("루프백 http가 아닌 시작 주소는 막는다", () => {
    const fake = fakeContents();
    hardenPreviewAttach(fake.asWebContents, "/app/preview.cjs");
    const event = fakeEvent();
    fake.contents.emit("will-attach-webview", event, {}, { src: "https://evil.example/" });
    expect(event.defaultPrevented).toBe(true);
  });

  it("붙은 guest에 이동·새 창 규칙을 건다", () => {
    const fake = fakeContents();
    const guest = fakeContents();
    hardenPreviewAttach(fake.asWebContents, "/app/preview.cjs");
    fake.contents.emit("did-attach-webview", fakeEvent(), guest.asWebContents);
    expect(guest.handlers.open).not.toBeNull();
    expect(guest.contents.listenerCount("will-navigate")).toBe(1);
  });
});

describe("hardenPreviewGuest", () => {
  it("file: 등은 이동을 막고 https·루프백 http는 둔다", () => {
    const guest = fakeContents();
    hardenPreviewGuest(guest.asWebContents, "/app/preview.cjs");
    const blocked = fakeEvent("file:///etc/passwd");
    const frameBlocked = fakeEvent("custom://x");
    const allowed = fakeEvent("https://auth.example.com/login");
    const redirected = fakeEvent("http://example.com/");
    guest.contents.emit("will-navigate", blocked);
    guest.contents.emit("will-frame-navigate", frameBlocked);
    guest.contents.emit("will-redirect", redirected);
    guest.contents.emit("will-navigate", allowed);
    expect(blocked.defaultPrevented).toBe(true);
    expect(frameBlocked.defaultPrevented).toBe(true);
    expect(redirected.defaultPrevented).toBe(true);
    expect(allowed.defaultPrevented).toBe(false);
  });

  it("허용 주소의 새 창은 같은 강제 설정의 작은 창, 나머지는 거부", () => {
    const guest = fakeContents();
    hardenPreviewGuest(guest.asWebContents, "/app/preview.cjs");
    expect(guest.handlers.open?.({ url: "https://accounts.example.com/" })).toEqual({
      action: "allow",
      overrideBrowserWindowOptions: {
        width: 480,
        height: 640,
        webPreferences: previewWebPreferences("/app/preview.cjs"),
      },
    });
    expect(guest.handlers.open?.({ url: "file:///etc/passwd" })).toEqual({ action: "deny" });
  });

  it("열린 팝업에도 같은 이동 규칙", () => {
    const guest = fakeContents();
    const popup = fakeContents();
    hardenPreviewGuest(guest.asWebContents, "/app/preview.cjs");
    guest.contents.emit("did-create-window", { webContents: popup.asWebContents });
    const blocked = fakeEvent("file:///etc/passwd");
    popup.contents.emit("will-navigate", blocked);
    expect(blocked.defaultPrevented).toBe(true);
  });
});

describe("hardenPreviewSession", () => {
  it("알림 포함 모든 권한 거부", () => {
    const request = vi.fn();
    const check = vi.fn();
    hardenPreviewSession({
      setPermissionRequestHandler: request,
      setPermissionCheckHandler: check,
    } as unknown as Session);
    const callback = vi.fn();
    request.mock.calls[0]?.[0](null, "notifications", callback);
    expect(callback).toHaveBeenCalledWith(false);
    expect(check.mock.calls[0]?.[0](null, "notifications")).toBe(false);
  });
});

describe("captureAllowed", () => {
  it("webview를 붙인 창만 캡처", () => {
    expect(captureAllowed(7, 7)).toBe(true);
    expect(captureAllowed(7, 8)).toBe(false);
    // webview guest가 아님 (hostWebContents 없음)
    expect(captureAllowed(null, 7)).toBe(false);
  });
});

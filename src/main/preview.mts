// UI 모드 프리뷰 webview 보안 강제 (설계 UI-MODE-PREVIEW 5.1)
import { join } from "node:path";
import type { Session, WebContents, WebPreferences } from "electron";
import { PREVIEW_PARTITION, isPreviewStart, previewNavigation } from "#shared/domain/preview.mts";

// 프리뷰 페이지마다 붙는 선택 스크립트
export const PREVIEW_PRELOAD = join(import.meta.dirname, "../preload/preview.cjs");
// Electron 앱 프리뷰에 CDP로 넣는 선택 스크립트 (설계 UI-MODE-ELECTRON 5.3)
export const PICK_INJECT_SCRIPT = join(import.meta.dirname, "../preload/pick-inject.cjs");

// 렌더러가 무엇을 넘기든 프리뷰 webview·팝업에 쓰는 설정
export const previewWebPreferences = (preloadPath: string): WebPreferences => ({
  preload: preloadPath,
  nodeIntegration: false,
  contextIsolation: true,
  sandbox: true,
  webSecurity: true,
  partition: PREVIEW_PARTITION,
});

export const previewAttachAllowed = (src: string): boolean => isPreviewStart(src);

// 프리뷰 안 이동은 루프백 http·https만, 새 창은 같은 강제 설정의 작은 창
export const hardenPreviewGuest = (guest: WebContents, preloadPath: string): void => {
  guest.on("will-navigate", (event) => void (previewNavigation(event.url) === "block" && event.preventDefault()));
  guest.on("will-frame-navigate", (event) => void (previewNavigation(event.url) === "block" && event.preventDefault()));
  // 서버 리다이렉트는 will-navigate가 안 뜸
  guest.on("will-redirect", (event) => void (previewNavigation(event.url) === "block" && event.preventDefault()));
  guest.setWindowOpenHandler(({ url }) =>
    previewNavigation(url) === "allow"
      ? {
          action: "allow",
          overrideBrowserWindowOptions: { width: 480, height: 640, webPreferences: previewWebPreferences(preloadPath) },
        }
      : { action: "deny" },
  );
  // 팝업(로그인 창)도 같은 이동 규칙
  guest.on("did-create-window", (win) => hardenPreviewGuest(win.webContents, preloadPath));
};

// 창이 붙이는 webview의 preload·격리·저장 공간을 main이 강제
export const hardenPreviewAttach = (contents: WebContents, preloadPath: string): void => {
  contents.on("will-attach-webview", (event, webPreferences, params) => {
    // Electron이 넘긴 객체를 고쳐야 적용되는 API라 여기만 변경
    Object.keys(webPreferences).forEach((key) => Reflect.deleteProperty(webPreferences, key));
    Object.assign(webPreferences, previewWebPreferences(preloadPath));
    previewAttachAllowed(params.src ?? "") || event.preventDefault();
  });
  contents.on("did-attach-webview", (_event, guest) => hardenPreviewGuest(guest, preloadPath));
};

// 프리뷰 저장 공간: 알림 포함 모든 권한 거부
export const hardenPreviewSession = (session: Session): void => {
  session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
};

// 캡처는 그 webview를 붙인 창(렌더러)만 (다른 창·다른 guest 차단)
export const captureAllowed = (guestHostId: number | null, senderId: number): boolean => guestHostId === senderId;

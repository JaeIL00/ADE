import { join } from "node:path";
import { BrowserWindow, type WebPreferences } from "electron";

/**
 * E2E 창을 보이지 않게 띄울지: 테스트가 사용자의 화면 작업(포커스·클릭)을 막지 않게.
 * 일반 빌드에서는 MODE 비교가 상수라 코드째 빠짐. ADE_E2E_VISIBLE=1이면 평소처럼 보임(디버깅)
 */
export const invisibleForE2e = (): boolean => import.meta.env.MODE === "e2e" && process.env["ADE_E2E_VISIBLE"] !== "1";

/**
 * 창 표시: E2E 투명 모드에서는 투명·클릭 통과·포커스 안 뺏기로 띄움 (그리기는 계속되어 화면 캡처 가능)
 * @param focus - 일반 모드에서 앞으로 가져와 포커스할지
 */
export const revealWindow = (win: BrowserWindow, focus = false): void =>
  invisibleForE2e()
    ? (win.setOpacity(0), win.setIgnoreMouseEvents(true), win.showInactive())
    : (win.show(), void (focus && win.focus()));

// 보안 기본값이 적용된 webPreferences (4.1)
export const secureWebPreferences: WebPreferences = {
  preload: join(import.meta.dirname, "../preload/index.cjs"),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  webSecurity: true,
  allowRunningInsecureContent: false,
  spellcheck: false,
  // E2E 투명 창은 비활성이라 타이머가 느려지지 않게 (툴팁 지연·애니메이션 대기)
  ...(invisibleForE2e() ? { backgroundThrottling: false } : {}),
};

// macOS 창 크롬에 맞춘 메인 창 (11.1). position: 새 창 계단식 배치 (없으면 화면 가운데)
export const createMainWindow = (position: { readonly x: number; readonly y: number } | null = null): BrowserWindow => {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    ...(position ?? {}),
    minWidth: 1024,
    minHeight: 640,
    show: false,
    titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 16, y: 13 },
    vibrancy: "sidebar",
    visualEffectState: "followWindow",
    backgroundColor: "#00000000",
    // UI 모드 프리뷰 webview: 붙는 내용은 main이 강제 (preview.mts)
    webPreferences: { ...secureWebPreferences, webviewTag: true },
  });

  // 빈 화면 깜빡임 방지
  win.once("ready-to-show", () => revealWindow(win));
  return win;
};

// 리버스 SSH 터미널 창 (목업 19-06): 960×600, 제목은 Host 이름
export const createSshWindow = (title: string): BrowserWindow => {
  const win = new BrowserWindow({
    width: 960,
    height: 600,
    minWidth: 480,
    minHeight: 320,
    show: false,
    title,
    titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 16, y: 13 },
    vibrancy: "sidebar",
    visualEffectState: "followWindow",
    backgroundColor: "#00000000",
    webPreferences: secureWebPreferences,
  });
  // 원격 프롬프트·페이지가 제목을 바꾸지 않게 (기기마다 pi@raspberrypi라 모두 같아짐)
  win.on("page-title-updated", (event) => event.preventDefault());
  win.once("ready-to-show", () => revealWindow(win, true));
  return win;
};

// 설정 창 (목업 12-A): 760×560 기본, 최소 680×480, 메인 창과 같은 창 크롬
export const createSettingsWindow = (): BrowserWindow => {
  const win = new BrowserWindow({
    width: 760,
    height: 560,
    minWidth: 680,
    minHeight: 480,
    show: false,
    title: "설정",
    titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 16, y: 13 },
    vibrancy: "sidebar",
    visualEffectState: "followWindow",
    backgroundColor: "#00000000",
    webPreferences: secureWebPreferences,
  });
  win.once("ready-to-show", () => revealWindow(win));
  return win;
};

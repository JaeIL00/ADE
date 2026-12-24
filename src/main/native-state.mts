import { type BrowserWindow, nativeTheme, systemPreferences } from "electron";
import { trafficLightYOf } from "#shared/domain/zoom.mts";
import type { AppSettings } from "#shared/domain/config.mts";
import type { MainEvent } from "#shared/ipc/main.contract.mts";

// "RRGGBBAA" → "#RRGGBB" (알파는 버림)
const toHexColor = (raw: string): string | null => (/^[0-9a-f]{6}/i.test(raw) ? `#${raw.slice(0, 6)}` : null);

// 시스템 강조 색 (설정이 꺼져 있으면 null → 앱 기본 액센트)
export const accentColorOf = (appearance: AppSettings["appearance"]): string | null =>
  appearance.useSystemAccent ? toHexColor(systemPreferences.getAccentColor()) : null;

// 앱 테마 설정 → 네이티브 테마 (vibrancy·신호등·메뉴·스크롤바까지 따라감, ARCH 11.2)
export const applyTheme = (appearance: AppSettings["appearance"]): void => {
  nativeTheme.themeSource = appearance.theme;
};

// 재질 설정 → 창 vibrancy (DS 7.3): Tinted는 vibrancy를 끄고 Renderer가 불투명 배경(--vibrancy-sidebar)을 칠함
export const applyMaterial = (win: BrowserWindow, appearance: AppSettings["appearance"]): void =>
  win.setVibrancy(appearance.material === "tinted" ? null : "sidebar");

/**
 * 창 포커스·전체 화면·시스템 강조 색 변화를 Renderer에 전달
 * @param getAppearance - 현재 외관 설정
 * @returns 구독 해제
 */
export const watchNativeState = (
  win: BrowserWindow,
  getAppearance: () => AppSettings["appearance"],
  send: (event: MainEvent) => void,
): (() => void) => {
  const onFocus = (): void => send({ type: "window.focusChanged", focused: true });
  const onBlur = (): void => send({ type: "window.focusChanged", focused: false });
  const onEnterFull = (): void => send({ type: "window.fullScreenChanged", fullScreen: true });
  const onLeaveFull = (): void => send({ type: "window.fullScreenChanged", fullScreen: false });
  win.on("focus", onFocus);
  win.on("blur", onBlur);
  win.on("enter-full-screen", onEnterFull);
  win.on("leave-full-screen", onLeaveFull);
  const subscription = systemPreferences.subscribeNotification("AppleColorPreferencesChangedNotification", () =>
    send({ type: "native.accentChanged", color: accentColorOf(getAppearance()) }),
  );
  return () => {
    win.off("focus", onFocus);
    win.off("blur", onBlur);
    win.off("enter-full-screen", onEnterFull);
    win.off("leave-full-screen", onLeaveFull);
    systemPreferences.unsubscribeNotification(subscription);
  };
};

/**
 * 앱 확대 배율 적용: 같은 origin 창은 Chromium이 함께 맞추지만 새 창·재시작을 위해 창마다 적용
 * 타이틀 바가 배율만큼 커지므로 신호등을 그 가운데로 옮김 (설정하지 않으면 확대할수록 위로 치우침)
 */
export const applyZoom = (win: BrowserWindow, zoom: number): void => {
  win.isDestroyed() || win.webContents.setZoomFactor(zoom);
  process.platform === "darwin" &&
    !win.isDestroyed() &&
    win.setWindowButtonPosition?.({ x: 16, y: trafficLightYOf(zoom) });
};

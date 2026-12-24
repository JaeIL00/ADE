import { create } from "zustand";
import type { AppSettings } from "#shared/domain/config.mts";

// 외관 결정에 쓰는 입력 (ARCH 11.2 표의 출처들)
export type AppearanceInputs = {
  readonly settings: AppSettings["appearance"];
  readonly systemDark: boolean;
  readonly contrastMore: boolean;
  readonly reducedTransparency: boolean;
  readonly focused: boolean;
  readonly fullScreen: boolean;
  readonly accent: string | null;
};

type HtmlAttribute = "data-theme" | "data-contrast" | "data-material" | "data-window-focus" | "data-fullscreen";

// <html>에 적용할 결과: null이면 속성 제거
export type ResolvedAppearance = {
  readonly attributes: Readonly<Record<HtmlAttribute, string | null>>;
  readonly accent: string | null;
};

/**
 * 외관 입력 → <html> 속성 (순수 함수)
 * @returns 데이터 속성과 --accent 값
 */
export const resolveAppearance = (inputs: AppearanceInputs): ResolvedAppearance => ({
  attributes: {
    "data-theme": inputs.settings.theme === "system" ? (inputs.systemDark ? "dark" : "light") : inputs.settings.theme,
    "data-contrast": inputs.contrastMore ? "more" : null,
    // 시스템 "투명도 줄이기"는 설정보다 우선
    "data-material": inputs.reducedTransparency ? "tinted" : inputs.settings.material,
    "data-window-focus": inputs.focused ? "focus" : "blur",
    "data-fullscreen": inputs.fullScreen ? "" : null,
  },
  accent: inputs.accent,
});

// 시스템 강조 색이 덮는 CSS 변수: 원래 값(*-active)을 덮어 창 비활성 회색(06-12 승인 예외 포함)이 그대로 동작
// (--accent를 인라인으로 덮으면 [data-window-focus=blur] 규칙보다 우선해 비활성에도 회색이 되지 않았음)
const ACCENT_PROPERTIES = ["--accent-active", "--accent-fill-active", "--accent-fill-hover-active"] as const;

// 결과를 문서에 반영 (DOM 부수 효과는 여기 한 곳)
export const applyAppearance = (root: HTMLElement, resolved: ResolvedAppearance): void => {
  (Object.entries(resolved.attributes) as [HtmlAttribute, string | null][]).forEach(([name, value]) =>
    value === null ? root.removeAttribute(name) : root.setAttribute(name, value),
  );
  // 시스템 강조 색은 채움 버튼 색까지 함께 덮음
  ACCENT_PROPERTIES.forEach((name) =>
    resolved.accent === null ? root.style.removeProperty(name) : root.style.setProperty(name, resolved.accent),
  );
};

type AppearanceStore = AppearanceInputs & {
  readonly update: (patch: Partial<AppearanceInputs>) => void;
};

// 외관 입력 상태
export const useAppearanceStore = create<AppearanceStore>()((set) => ({
  settings: { theme: "system", material: "standard", useSystemAccent: false, zoom: 1 },
  systemDark: false,
  contrastMore: false,
  reducedTransparency: false,
  focused: true,
  fullScreen: false,
  accent: null,
  update: (patch) => set(patch),
}));

// 미디어 쿼리 하나를 스토어 필드에 연결
const bindMedia = (query: string, key: "systemDark" | "contrastMore" | "reducedTransparency"): (() => void) => {
  const media = window.matchMedia(query);
  const sync = (): void => useAppearanceStore.getState().update({ [key]: media.matches });
  sync();
  media.addEventListener("change", sync);
  return () => media.removeEventListener("change", sync);
};

/**
 * 외관 동기화 시작: 미디어 쿼리·Main 이벤트·설정 → <html> 속성
 * @returns 정리 함수
 */
export const startAppearanceSync = (hasBridge: boolean): (() => void) => {
  const root = document.documentElement;
  const unsubscribeStore = useAppearanceStore.subscribe((state) => applyAppearance(root, resolveAppearance(state)));
  const unbindMedia = [
    bindMedia("(prefers-color-scheme: dark)", "systemDark"),
    bindMedia("(prefers-contrast: more)", "contrastMore"),
    bindMedia("(prefers-reduced-transparency: reduce)", "reducedTransparency"),
  ];
  const { update } = useAppearanceStore.getState();
  const unsubscribeMain = hasBridge
    ? window.ade.onMainEvent((event) => {
        event.type === "window.focusChanged" && update({ focused: event.focused });
        event.type === "window.fullScreenChanged" && update({ fullScreen: event.fullScreen });
        event.type === "native.accentChanged" && update({ accent: event.color });
        event.type === "settings.changed" && update({ settings: event.config.appearance });
      })
    : () => undefined;
  hasBridge &&
    void window.ade
      .invoke("settings.get", {})
      .then((result) => result.ok && update({ settings: result.value.appearance }));
  applyAppearance(root, resolveAppearance(useAppearanceStore.getState()));

  return () => {
    unsubscribeStore();
    unbindMedia.forEach((unbind) => unbind());
    unsubscribeMain();
  };
};

import { create } from "zustand";
import type { AppSettings } from "#shared/domain/config.mts";
import { hasAdeBridge } from "../lib/runtime.mts";

export type ViewPrefs = AppSettings["view"];

type ViewPrefsStore = ViewPrefs & {
  readonly load: (prefs: ViewPrefs) => void;
  // 바로 반영하고 설정에 저장 (다른 창은 settings.changed로 맞춤)
  readonly set: (patch: Partial<ViewPrefs>) => void;
};

/**
 * 보기 선호 (백로그 1·6): 앱 설정 view에 저장
 */
export const useViewPrefs = create<ViewPrefsStore>()((set, get) => ({
  gitTree: false,
  chatCompact: false,
  overlayChatWidth: 440,
  overlayChatHeight: 0.45,
  load: (prefs) => set(prefs),
  set: (patch) => {
    const { gitTree, chatCompact, overlayChatWidth, overlayChatHeight } = get();
    const next = { gitTree, chatCompact, overlayChatWidth, overlayChatHeight, ...patch };
    set(next);
    hasAdeBridge() && void window.ade.invoke("settings.update", { patch: { view: next } });
  },
}));

/**
 * 설정 불러오기·변경 구독 시작
 * @returns 정리 함수
 */
export const startViewPrefsSync = (): (() => void) => {
  const { load } = useViewPrefs.getState();
  hasAdeBridge() && void window.ade.invoke("settings.get", {}).then((result) => result.ok && load(result.value.view));
  return hasAdeBridge()
    ? window.ade.onMainEvent((event) => {
        event.type === "settings.changed" && load(event.config.view);
        // 메뉴·단축키·팔레트 (백로그 6)
        event.type === "menu.command" &&
          event.command === "chat.compactView" &&
          useViewPrefs.getState().set({ chatCompact: !useViewPrefs.getState().chatCompact });
      })
    : () => undefined;
};

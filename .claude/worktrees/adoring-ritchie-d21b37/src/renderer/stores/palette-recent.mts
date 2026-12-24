import { create } from "zustand";
import { touchRecentCommand } from "#shared/domain/palette.mts";
import type { ShortcutId } from "#shared/shortcuts.mts";
import { hasAdeBridge } from "../lib/runtime.mts";

type PaletteRecentStore = {
  readonly recentCommands: readonly string[];
  readonly load: (recentCommands: readonly string[]) => void;
  // 바로 반영하고 설정에 저장 (다른 창은 settings.changed로 맞춤)
  readonly touch: (id: ShortcutId) => void;
};

/**
 * 팔레트 최근 명령: 앱 설정 palette에 저장
 */
export const usePaletteRecent = create<PaletteRecentStore>()((set, get) => ({
  recentCommands: [],
  load: (recentCommands) => set({ recentCommands }),
  touch: (id) => {
    const recentCommands = touchRecentCommand(get().recentCommands, id);
    set({ recentCommands });
    hasAdeBridge() &&
      void window.ade.invoke("settings.update", { patch: { palette: { recentCommands: [...recentCommands] } } });
  },
}));

/**
 * 설정 불러오기·변경 구독 시작
 * @returns 정리 함수
 */
export const startPaletteRecentSync = (): (() => void) => {
  const { load } = usePaletteRecent.getState();
  hasAdeBridge() &&
    void window.ade.invoke("settings.get", {}).then((result) => result.ok && load(result.value.palette.recentCommands));
  return hasAdeBridge()
    ? window.ade.onMainEvent((event) => {
        event.type === "settings.changed" && load(event.config.palette.recentCommands);
      })
    : () => undefined;
};

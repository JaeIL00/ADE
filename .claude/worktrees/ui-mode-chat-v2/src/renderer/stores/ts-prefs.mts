import { create } from "zustand";
import { type AppSettings, defaultConfig } from "#shared/domain/config.mts";
import { hasAdeBridge } from "../lib/runtime.mts";

export type TsPrefs = AppSettings["typescript"];

// 설정 › TypeScript (목업 12-11): 자동 재시작(Workspace Host로 전달) · 낡은 진단 감지(이 창에서 판단)
export const useTsPrefs = create<TsPrefs>()(() => defaultConfig().typescript);

/**
 * 설정 불러오기·변경 구독 시작 (설정 창에서 바꾸면 settings.changed로 맞춤)
 * @returns 정리 함수
 */
export const startTsPrefsSync = (): (() => void) => {
  hasAdeBridge() &&
    void window.ade
      .invoke("settings.get", {})
      .then((result) => result.ok && useTsPrefs.setState(result.value.typescript));
  return hasAdeBridge()
    ? window.ade.onMainEvent((event) => {
        event.type === "settings.changed" && useTsPrefs.setState(event.config.typescript);
      })
    : () => undefined;
};

import { hasAdeBridge } from "../../lib/runtime.mts";
import type { SettingsSectionId } from "./settings-model.mts";

// 설정 창 열기 (바로가기면 그 항목으로): 메인 창 어디서나 같은 길
export const openSettings = (section?: SettingsSectionId): void => {
  hasAdeBridge() && void window.ade.invoke("settings.open", section ? { section } : {});
};

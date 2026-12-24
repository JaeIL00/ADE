import { hasAdeBridge } from "../../lib/runtime.mts";
import type { SettingsScope, SettingsSectionId } from "./settings-model.mts";

/**
 * 설정 창 열기 (바로가기면 그 항목으로): 메인 창 어디서나 같은 길
 * @param section - 항목 (항목이 범위를 정함)
 * @param scope - 항목 없이 범위만 (저장소·작업 공간은 이 창의 저장소·지금 작업 공간)
 */
export const openSettings = (section?: SettingsSectionId, scope?: SettingsScope): void => {
  hasAdeBridge() &&
    void window.ade.invoke("settings.open", { ...(section ? { section } : {}), ...(scope ? { scope } : {}) });
};

import { useCallback, useEffect, useState } from "react";
import type { SettingsContext } from "#shared/domain/config.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";

const NO_CONTEXT: SettingsContext = { repo: null, workspace: null };

/**
 * 설정 창 대상 (목업 12-E): 설정을 마지막으로 연 메인 창의 저장소·지금 작업 공간
 * 다시 열리거나(settings.navigate) 창으로 돌아올 때 다시 읽음 — 그사이 작업 공간을 옮겼을 수 있음
 */
export const useSettingsContext = () => {
  const bridged = hasAdeBridge();
  const [context, setContext] = useState<SettingsContext>(NO_CONTEXT);
  const refresh = useCallback(async (): Promise<void> => {
    const result = bridged ? await window.ade.invoke("settings.context", {}) : null;
    result?.ok && setContext(result.value);
  }, [bridged]);
  useEffect(() => {
    void refresh();
    return bridged
      ? window.ade.onMainEvent((event) => {
          (event.type === "settings.navigate" || (event.type === "window.focusChanged" && event.focused)) &&
            void refresh();
        })
      : undefined;
  }, [bridged, refresh]);
  return { context, refresh };
};

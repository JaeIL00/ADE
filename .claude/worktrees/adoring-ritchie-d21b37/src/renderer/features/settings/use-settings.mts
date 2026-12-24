import { useCallback, useEffect, useState } from "react";
import { type AppConfig, defaultConfig } from "#shared/domain/config.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { type EditableKey, type FieldErrors, validateSetting } from "./settings-model.mts";

/**
 * 설정 읽기·즉시 저장 (목업 12-A: 저장 버튼 없음, 변경 즉시 적용)
 * 검증에 실패한 묶음은 저장하지 않고 필드 오류로 보여줌
 */
export const useSettings = () => {
  const bridged = hasAdeBridge();
  const [config, setConfig] = useState<AppConfig>(defaultConfig);
  const [errors, setErrors] = useState<Partial<Record<EditableKey, FieldErrors>>>({});

  // 다른 창(메인 창)에서 바뀐 설정도 반영
  useEffect(() => {
    const off = bridged
      ? window.ade.onMainEvent((event) => {
          event.type === "settings.changed" && setConfig(event.config);
        })
      : () => undefined;
    bridged && void window.ade.invoke("settings.get", {}).then((result) => result.ok && setConfig(result.value));
    return off;
  }, [bridged]);

  const update = useCallback(
    async <K extends EditableKey>(key: K, value: AppConfig[K]): Promise<void> => {
      const invalid = validateSetting(key, value);
      setErrors((current) => ({ ...current, [key]: invalid ?? {} }));
      const result =
        invalid || !bridged ? null : await window.ade.invoke("settings.update", { patch: { [key]: value } });
      result?.ok && setConfig(result.value);
      result && !result.ok && setErrors((current) => ({ ...current, [key]: { [key]: result.error.message } }));
      // 미리보기(브리지 없음)는 화면 상태만 바꿈
      !bridged && !invalid && setConfig((current) => ({ ...current, [key]: value }));
    },
    [bridged],
  );

  // 프로젝트 항목(project.update)을 바꾼 뒤 다시 읽기 (settings.changed는 앱 설정만 알림)
  const reload = useCallback(async (): Promise<void> => {
    const result = bridged ? await window.ade.invoke("settings.get", {}) : null;
    result?.ok && setConfig(result.value);
  }, [bridged]);

  return { config, errors, update, reload };
};

import { useCallback, useEffect, useState } from "react";
import { DEFAULT_REPO_SETTINGS, type RepoSettings } from "#shared/domain/workspace.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { type FieldErrors, type RepoEditableKey, validateRepoSetting } from "./settings-model.mts";

/**
 * 설정 › 저장소 읽기·즉시 저장 (목업 12-E): 전역 설정과 같은 규칙 — 검증에 실패한 묶음은 저장하지 않고 필드 오류로
 * @param repo - 대상 저장소 루트 (없으면 기본값만 보여 줌)
 */
export const useRepoSettingsEditor = (repo: string | null) => {
  const bridged = hasAdeBridge();
  const [settings, setSettings] = useState<RepoSettings>(DEFAULT_REPO_SETTINGS);
  const [errors, setErrors] = useState<Partial<Record<RepoEditableKey, FieldErrors>>>({});

  // 대상이 바뀌면 그 저장소 값으로, 메인 창(커밋 방식 메뉴·새 작업 공간 시트)에서 바뀐 값도 반영
  useEffect(() => {
    const active = { value: true };
    setSettings(DEFAULT_REPO_SETTINGS);
    setErrors({});
    repo &&
      bridged &&
      void window.ade
        .invoke("repoSettings.get", { repo })
        .then((result) => active.value && result.ok && setSettings(result.value));
    const off = bridged
      ? window.ade.onMainEvent((event) => {
          event.type === "repoSettings.changed" && event.repo === repo && setSettings(event.settings);
        })
      : () => undefined;
    return () => {
      active.value = false;
      off();
    };
  }, [bridged, repo]);

  const update = useCallback(
    async <K extends RepoEditableKey>(key: K, value: RepoSettings[K]): Promise<void> => {
      const invalid = validateRepoSetting(key, value);
      setErrors((current) => ({ ...current, [key]: invalid ?? {} }));
      const result =
        invalid || !bridged || !repo
          ? null
          : await window.ade.invoke("repoSettings.update", { repo, patch: { [key]: value } });
      result?.ok && setSettings(result.value);
      result && !result.ok && setErrors((current) => ({ ...current, [key]: { [key]: result.error.message } }));
      // 미리보기(브리지 없음)는 화면 상태만 바꿈
      !bridged && !invalid && setSettings((current) => ({ ...current, [key]: value }));
    },
    [bridged, repo],
  );

  return { settings, errors, update };
};

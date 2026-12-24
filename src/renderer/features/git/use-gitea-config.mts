import { useCallback, useEffect, useState } from "react";
import type { AppSettings } from "#shared/domain/config.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";

export type GiteaConfig = AppSettings["gitea"];

const EMPTY: GiteaConfig = { domains: [], ignored: [] };

/**
 * Gitea 설정 (도메인 · 묻지 않을 호스트): 설정 창에서 바꾸면 바로 따름
 * @returns 지금 값과 저장 함수 (성공하면 true)
 */
export const useGiteaConfig = (): {
  readonly gitea: GiteaConfig;
  readonly save: (next: GiteaConfig) => Promise<boolean>;
} => {
  const [gitea, setGitea] = useState<GiteaConfig>(EMPTY);
  useEffect(() => {
    hasAdeBridge() &&
      void window.ade.invoke("settings.get", {}).then((result) => {
        result.ok && setGitea(result.value.gitea);
      });
  }, []);
  useEffect(
    () =>
      hasAdeBridge()
        ? window.ade.onMainEvent((event) => {
            event.type === "settings.changed" && setGitea(event.config.gitea);
          })
        : undefined,
    [],
  );
  const save = useCallback(async (next: GiteaConfig): Promise<boolean> => {
    const result = hasAdeBridge() ? await window.ade.invoke("settings.update", { patch: { gitea: next } }) : null;
    result?.ok && setGitea(result.value.gitea);
    return result?.ok ?? false;
  }, []);
  return { gitea, save };
};

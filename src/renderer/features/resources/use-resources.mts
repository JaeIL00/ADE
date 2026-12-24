import { useEffect } from "react";
import { create } from "zustand";
import type { ResourceSnapshot } from "#shared/domain/resources.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";

// 앱 전체 리소스 (상태 바 "대화 3/4 · 메모리 2.1 GB"): 창에 하나, 들어가 있는 작업 공간의 상태 바가 물음

// 묻는 간격 (ps·sysctl 한 번씩이라 가벼움)
const POLL_MS = 5_000;

export const useResourceStore = create<{ readonly snapshot: ResourceSnapshot | null }>(() => ({ snapshot: null }));

// 지금 값 다시 묻기 (대화 탭을 열고 닫은 직후)
export const refreshResources = async (): Promise<void> => {
  const result = hasAdeBridge() ? await window.ade.invoke("workspaces.resources", {}) : null;
  result?.ok && useResourceStore.setState({ snapshot: result.value });
};

/**
 * 리소스 주기 조회 (보이는 동안만)
 * @param enabled - 들어가 있는 작업 공간의 상태 바만 (숨긴 작업 공간은 묻지 않음)
 */
export const useResourcePolling = (enabled: boolean): void => {
  useEffect(() => {
    const tick = (): void => void (document.visibilityState === "visible" && refreshResources());
    enabled && tick();
    const timer = enabled ? setInterval(tick, POLL_MS) : null;
    return () => {
      timer && clearInterval(timer);
    };
  }, [enabled]);
};

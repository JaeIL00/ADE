import { useEffect, useState } from "react";
import type { PrepareState } from "#shared/domain/workspace-snapshot.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";

/**
 * 이 작업 공간의 만들기 진행 (설계 6.1): 처음 상태 + workspaces.prepare 이벤트
 * @returns 진행 중이 아니면 null
 */
export const usePrepareState = (id: string): PrepareState | null => {
  const [state, setState] = useState<PrepareState | null>(null);
  useEffect(() => {
    const active = { value: true };
    hasAdeBridge() &&
      void window.ade
        .invoke("workspaces.prepareState", { id })
        .then((result) => active.value && result.ok && result.value && setState(result.value));
    const off = hasAdeBridge()
      ? window.ade.onMainEvent((event) => {
          event.type === "workspaces.prepare" && event.state.id === id && setState(event.state);
        })
      : undefined;
    return () => {
      active.value = false;
      off?.();
    };
  }, [id]);
  return state;
};

// 설정 스크립트 실패를 Claude에게 맡기는 첫 프롬프트 (실패 로그를 앞에 붙임, 6.1)
export const fixSetupPrompt = (state: PrepareState): string => {
  const setup = state.steps.find((step) => step.step === "setup");
  const log = state.log.slice(-60).join("\n");
  return [
    `작업 공간 설정 스크립트가 실패했습니다 (${setup?.message ?? "종료 코드 알 수 없음"}).`,
    "아래 로그를 보고 원인을 고쳐 주세요.",
    "",
    "```",
    log,
    "```",
    ...(state.prompt ? ["", "그다음 할 일:", state.prompt] : []),
  ].join("\n");
};

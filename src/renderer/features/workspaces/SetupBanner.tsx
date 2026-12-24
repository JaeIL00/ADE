import { useEffect, useRef } from "react";
import { useScope } from "../../stores/scope.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { PrepareSteps } from "./PrepareSteps.tsx";
import { fixSetupPrompt, usePrepareState } from "./use-prepare.mts";

/**
 * 프로젝트가 열린 뒤의 준비 (설계 6.1): 설정 스크립트 진행·실패 + 첫 프롬프트 자동 전송
 * 끝나면 사라짐. 대화 패널 맨 위 (빈 상태 자리)
 * @param ready - 대화를 보낼 수 있음 (Agent 연결·사전 점검 통과)
 */
export const SetupBanner: React.FC<{ readonly ready: boolean; readonly onSend: (text: string) => void }> = ({
  ready,
  onSend,
}) => {
  const selfId = useScope().id;
  const state = usePrepareState(selfId);
  const sent = useRef(false);
  const promptStep = state?.steps.find((step) => step.step === "prompt");
  const due = ready && state !== null && promptStep?.status === "running" && state.prompt !== null;
  // 첫 프롬프트: 설정이 끝났거나 건너뛰었을 때 한 번
  useEffect(() => {
    const prompt = due && !sent.current ? (state?.prompt ?? null) : null;
    prompt && (sent.current = true);
    prompt && onSend(prompt);
    due && hasAdeBridge() && void window.ade.invoke("workspaces.promptSent", { id: selfId });
  }, [due, onSend, selfId, state?.prompt]);
  const active =
    state !== null &&
    state.root !== null &&
    state.steps.some((step) => step.status === "running" || step.status === "failed" || step.status === "pending");
  const fix = (): void => {
    sent.current = true;
    state && onSend(fixSetupPrompt(state));
    hasAdeBridge() && void window.ade.invoke("workspaces.setup", { id: selfId, action: "ignore" });
    hasAdeBridge() && void window.ade.invoke("workspaces.promptSent", { id: selfId });
  };
  return active && state ? (
    // 대화와는 선 대신 재질로 구분 (DS 6.2: 바와 콘텐츠 사이 구분선 금지)
    <div data-component="SetupBanner" className="bg-surface-sunken px-inset-panel py-stack-sm">
      <PrepareSteps state={state} {...(ready ? { onFixWithClaude: fix } : {})} />
    </div>
  ) : null;
};

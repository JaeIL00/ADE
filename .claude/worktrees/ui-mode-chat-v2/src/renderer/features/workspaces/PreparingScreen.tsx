import { useEffect } from "react";
import { Button } from "../../components/ui/Button.tsx";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { enterWorkspace } from "./use-workspaces.mts";
import { PrepareSteps } from "./PrepareSteps.tsx";
import { usePrepareState } from "./use-prepare.mts";
import { LoadingText } from "../../components/ui/Spinner.tsx";

/**
 * 만들자마자 들어간 화면 (설계 6.1, 목업 17-11·12): 폴더가 준비되면 onReady로 프로젝트를 엶
 * 실패하면 [그 작업 공간으로 이동] [닫기]
 */
export const PreparingScreen: React.FC<{
  readonly id: string;
  // 폴더가 준비됨 (분기면 이어서 열 대화)
  readonly onReady: (root: string, resume: string | null) => void;
}> = ({ id, onReady }) => {
  const state = usePrepareState(id);
  const root = state?.root ?? null;
  const resume = state?.resume ?? null;
  // 폴더가 준비되면 프로젝트 열기 (같은 화면에서 작업 화면으로)
  useEffect(() => {
    root && onReady(root, resume);
  }, [root, resume, onReady]);
  const dismiss = (): void => void (hasAdeBridge() && window.ade.invoke("workspaces.dismissPrepare", { id }));
  return (
    <div data-component="PreparingScreen" className="flex min-h-0 flex-1 flex-col">
      <header className="h-bar-lg shrink-0 app-drag" />
      <div className="mx-auto flex w-sheet max-w-full flex-col gap-stack-lg p-inset-page">
        {state ? (
          <PrepareSteps state={state} />
        ) : (
          <LoadingText className="text-callout text-fg-secondary">준비 중…</LoadingText>
        )}
        {state?.failure && (
          <div className="flex gap-2">
            {state.failure.kind === "branchInUse" && state.failure.usedBy && (
              <Button variant="secondary" onClick={() => state.failure?.usedBy && enterWorkspace(state.failure.usedBy)}>
                그 작업 공간으로 이동
              </Button>
            )}
            <Button variant="primary" onClick={dismiss}>
              닫기
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};

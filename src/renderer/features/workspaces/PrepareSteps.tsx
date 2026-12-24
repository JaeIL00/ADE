import { PREPARE_STEP_LABEL, type PrepareState } from "#shared/domain/workspace-snapshot.mts";
import { Button } from "../../components/ui/Button.tsx";
import { Disclosure } from "../../components/ui/Disclosure.tsx";
import { cn } from "../../lib/cn.mts";
import { useNow } from "../../lib/use-now.mts";
import { Icon } from "../../theme/icons.tsx";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { Spinner } from "../../components/ui/Spinner.tsx";

// 단계 기호 (색만으로 구분하지 않게, 12장)
const MARK: Readonly<Record<PrepareState["steps"][number]["status"], string>> = {
  pending: "○",
  running: "⟳",
  done: "✓",
  warn: "!",
  failed: "!",
  skipped: "–",
};

const TONE: Readonly<Record<PrepareState["steps"][number]["status"], string>> = {
  pending: "text-fg-tertiary",
  running: "text-info",
  done: "text-success",
  warn: "text-warning",
  failed: "text-danger",
  skipped: "text-fg-tertiary",
};

const setupAction = (id: string, action: "skip" | "retry" | "ignore"): void =>
  void (hasAdeBridge() && window.ade.invoke("workspaces.setup", { id, action }));

/**
 * 작업 공간 준비 단계 (설계 6.1, 목업 17-11·12): 브랜치 → 폴더 → 파일 복사 → 설정 스크립트 → 첫 프롬프트
 * @param onFixWithClaude - 설정 실패를 Claude에게 맡기기 (프로젝트가 열린 뒤에만)
 */
export const PrepareSteps: React.FC<{
  readonly state: PrepareState;
  readonly onFixWithClaude?: () => void;
}> = ({ state, onFixWithClaude }) => {
  const now = useNow();
  const setup = state.steps.find((step) => step.step === "setup");
  const elapsed = Math.max(0, Math.round((now - state.startedAt) / 1000));
  return (
    <div data-component="PrepareSteps" className="flex flex-col gap-stack-sm">
      <span className="flex items-center gap-2 text-headline text-fg">
        {state.failure ? (
          <Icon concept="resultFailed" size={16} className="text-danger" />
        ) : (
          <Spinner size={16} className="text-info" />
        )}
        {state.failure ? "작업 공간을 만들지 못했습니다" : "작업 공간 준비 중"}
      </span>
      <ol className="flex flex-col gap-1">
        {state.steps
          .filter((step) => step.status !== "skipped")
          .map((step) => (
            <li key={step.step} data-step={step.step} data-status={step.status} className="flex gap-2 text-callout">
              <span aria-hidden className={cn("w-4 shrink-0 text-center", TONE[step.status])}>
                {MARK[step.status]}
              </span>
              <span className={cn("min-w-0 flex-1", step.status === "pending" ? "text-fg-tertiary" : "text-fg")}>
                {PREPARE_STEP_LABEL[step.step]}
                {step.message && <span className="text-fg-secondary"> · {step.message}</span>}
                {step.step === "setup" && step.status === "running" && (
                  <span className="text-fg-tertiary numeric"> · {elapsed}초</span>
                )}
              </span>
            </li>
          ))}
      </ol>
      {state.failure && (
        <p role="alert" className="text-callout text-danger">
          {state.failure.kind === "branchInUse"
            ? "다른 작업 공간이 이 브랜치를 쓰고 있습니다."
            : state.failure.message.split("\n")[0]}
        </p>
      )}
      {setup?.status === "running" && (
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => setupAction(state.id, "skip")}>
            건너뛰고 시작
          </Button>
        </div>
      )}
      {setup?.status === "failed" && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => setupAction(state.id, "retry")}>
            다시 실행
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setupAction(state.id, "ignore")}>
            무시하고 시작
          </Button>
          {onFixWithClaude && (
            <Button size="sm" variant="primary" onClick={onFixWithClaude}>
              Claude에게 고쳐 달라고 하기
            </Button>
          )}
        </div>
      )}
      {state.log.length > 0 && (
        <Disclosure summary={`로그 보기 (${state.log.length}줄)`}>
          <pre className="max-h-(--prepare-log-h) overflow-auto rounded-md bg-surface-sunken p-inset-card text-caption text-fg-secondary">
            {state.log.join("\n")}
          </pre>
        </Disclosure>
      )}
    </div>
  );
};

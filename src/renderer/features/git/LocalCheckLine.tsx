import type { PlanChecks } from "#shared/domain/plan.mts";
import { Button } from "../../components/ui/Button.tsx";
import { cn } from "../../lib/cn.mts";
import { useNow } from "../../lib/use-now.mts";
import { type WorkspaceClient, useTaskGitState } from "../../queries/fs.mts";
import { useChatStore } from "../../stores/chat.mts";
import { CHECK_TONE_CLASS, checkRowOf } from "../plan/plan-checks.mts";

type LocalCheckLineProps = {
  readonly client: WorkspaceClient;
  readonly checks: PlanChecks | null;
  readonly running: boolean;
  readonly onRun: () => void;
};

/**
 * Git 패널 로컬 검증 결과 한 줄 (목업 24-10b): "로컬 검증 · lint 실패 · 방금" [다시 실행]
 */
export const LocalCheckLine: React.FC<LocalCheckLineProps> = ({ client, checks, running, onRun }) => {
  // Claude가 일하는 동안은 파일이 바뀔 때마다 git을 돌리지 않음 (끝나면 한 번)
  const chatRunning = useChatStore((state) => state.running);
  const { facts } = useTaskGitState(client, null, !chatRunning);
  const now = useNow();
  // 지문을 아직 못 받았으면 검사 때 것으로 (불러오는 동안 "변경 전 결과"로 깜빡이지 않게)
  const row = checkRowOf(checks, facts ? facts.tree : (checks?.tree ?? null), running ? [] : null, now);
  return (
    <div
      data-component="LocalCheckLine"
      className="mt-stack-xs flex items-center gap-2 rounded-md border border-separator bg-surface-sunken px-4 py-1 text-caption"
    >
      <span className="shrink-0 text-fg">로컬 검증</span>
      <span className={cn("min-w-0 flex-1 truncate text-right numeric", CHECK_TONE_CLASS[row.tone])}>{row.brief}</span>
      <Button size="sm" variant="plain" disabled={running} onClick={onRun}>
        {running ? "실행 중" : "다시 실행"}
      </Button>
    </div>
  );
};

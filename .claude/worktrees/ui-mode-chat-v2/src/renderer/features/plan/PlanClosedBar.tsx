import { useEffect, useState } from "react";
import type { Plan } from "#shared/domain/plan.mts";
import {
  entryIdOf,
  isRevertOf,
  promotionFor,
  revertNeedlesOf,
  revertRequest,
  rulePromotionRequest,
  watchDaysLeft,
  withProblem,
  withSettled,
} from "#shared/domain/task-ledger.mts";
import { Badge } from "../../components/ui/Badge.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { type WorkspaceClient, useRevertSubjects } from "../../queries/fs.mts";
import { ledgerKeyOf, useLedger, useLedgers } from "../../stores/ledger.mts";
import { useRepoSettings } from "../../stores/repo-settings.mts";
import { AfterMergePanel } from "../task/ReviewPanels.tsx";
import { openNewWorkspaceSheet } from "../workspaces/use-workspaces.mts";
import { planEntryIdOf } from "./merge-input.mts";

type PlanClosedBarProps = {
  readonly plan: Plan;
  readonly root: string;
  readonly branch: string;
  readonly client: WorkspaceClient;
  readonly onNewPlan: () => void;
  readonly onLater: () => void;
};

/**
 * 병합으로 닫힌 계획 (목업 24-13): 계획 줄 자리에 "계획이 닫혔어요" · [새 계획] [나중에], 그 아래 병합 뒤 (감시·문제·규칙 PR)
 * 병합 기록이 없으면(손으로 닫음) 아무것도 그리지 않음
 */
export const PlanClosedBar: React.FC<PlanClosedBarProps> = ({ plan, root, branch, client, onNewPlan, onLater }) => {
  const ledgerKey = ledgerKeyOf(useRepoSettings((state) => state.repo) ?? root);
  const ledger = useLedger(ledgerKey);
  // PR 병합이면 그 PR, 작업 공간 병합(시트·메뉴)이면 이 계획의 로컬 id
  const ids = [entryIdOf(branch, plan.pr), planEntryIdOf(branch, plan)];
  // 같은 브랜치 옛 계획의 작업 공간 병합(같은 id)과 섞이지 않게 이 계획을 만든 뒤의 병합만
  const entry =
    ledger.entries.find((item) => ids.includes(item.id) && item.mergedAt !== null && item.mergedAt >= plan.createdAt) ??
    null;
  const id = entry?.id ?? "";
  const promotion = entry ? promotionFor(ledger, entry.id) : null;
  // 감시 남은 날은 일 단위라 화면을 연 시각으로 충분
  const [openedAt] = useState(Date.now);
  const watching = entry ? watchDaysLeft(entry, openedAt) > 0 : false;
  // 감시 (R3): 기준 브랜치에서 이 병합을 되돌린 커밋을 찾으면 사고로 남김
  const reverts = useRevertSubjects(
    client,
    entry && watching && !entry.problem ? entry.base : null,
    entry?.mergedAt ?? null,
  );
  const revertSubject =
    entry && reverts ? (reverts.find((subject) => isRevertOf(subject, revertNeedlesOf(entry))) ?? null) : null;
  useEffect(() => {
    revertSubject &&
      useLedgers
        .getState()
        .update(ledgerKey, (current) =>
          withProblem(current, id, `기준 브랜치에서 되돌렸어요 (${revertSubject})`, Date.now()),
        );
    // 되돌림 커밋을 처음 찾았을 때만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revertSubject]);
  const settle = (): void => {
    promotion && useLedgers.getState().update(ledgerKey, (current) => withSettled(current, promotion.kind));
  };
  return entry ? (
    <section
      data-component="PlanClosed"
      aria-label="닫힌 계획"
      className="flex shrink-0 flex-col gap-2 border-b border-separator bg-surface-sunken px-inset-panel py-2"
    >
      <div className="flex min-w-0 items-center gap-3">
        <Badge tone="success">{entry.pr !== null ? `PR #${entry.pr} 병합됨` : "작업 공간 병합됨"}</Badge>
        <span className="min-w-0 flex-1 truncate text-callout text-fg-secondary">
          계획이 닫혔어요 · 새 계획을 만들까요?
        </span>
        <Button size="sm" variant="primary" onClick={onNewPlan}>
          새 계획
        </Button>
        <Button size="sm" variant="plain" onClick={onLater}>
          나중에
        </Button>
      </div>
      <AfterMergePanel
        promotion={
          promotion
            ? {
                title: promotion.title,
                refs: promotion.entries.map((item) => (item.pr !== null ? `PR #${item.pr}` : item.branch)),
              }
            : null
        }
        problem={entry.problem?.note ?? null}
        watching={watching}
        onDismissPromotion={settle}
        onPromote={() => {
          promotion && openNewWorkspaceSheet(rulePromotionRequest(promotion));
          settle();
        }}
        onProblem={(note) =>
          useLedgers.getState().update(ledgerKey, (current) => withProblem(current, id, note, Date.now()))
        }
        onRevert={() => openNewWorkspaceSheet(revertRequest(entry))}
      />
    </section>
  ) : null;
};

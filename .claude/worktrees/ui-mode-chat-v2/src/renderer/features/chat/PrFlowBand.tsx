import type { PullRequestInfo } from "#shared/domain/pr.mts";
import { reviewPrOf } from "#shared/domain/review-request.mts";
import type { SkillEntry } from "#shared/domain/skill.mts";
import { Button } from "../../components/ui/Button.tsx";
import { cn } from "../../lib/cn.mts";
import type { WorkspaceClient } from "../../queries/fs.mts";
import { useChatStore } from "../../stores/chat.mts";
import { useReviewPrefs } from "../../stores/review-prefs.mts";
import { reviewRecordKeyOf, useReviewRecord } from "../../stores/review-records.mts";
import { useScope } from "../../stores/scope.mts";
import { Icon } from "../../theme/icons.tsx";
import { SkillLinkButtons } from "./ReviewFlowBar.tsx";
import { prFlowViewOf } from "./review-flow.mts";
import { openGitPanel } from "./ShipStatusBridge.tsx";
import { useShipStatus } from "./use-ship-status.mts";

type PrFlowBandProps = {
  readonly client: WorkspaceClient;
  // 작업 공간의 기준 브랜치 (단일 작업이면 null)
  readonly base: string | null;
  readonly isWorkspace: boolean;
  // 작업 공간 폴더 (리뷰 기록 키)
  readonly root: string;
  // 새 대화로 PR 코드 리뷰 요청 (⌥⌘R과 같은 길)
  readonly onReview: (pr: PullRequestInfo) => void;
  // 같은 대화로 보내기 (병합 뒤 회고·인계 스킬)
  readonly onSend: (text: string) => void;
  // 설치된 스킬
  readonly installed: readonly SkillEntry[];
};

/**
 * PR 흐름 띠: 현재 브랜치에 PR이 있을 때만 입력창 위에 AI 리뷰 → 확인 → 수정 → 병합 단계를 보임 (병합 뒤엔 회고·인계)
 * 리뷰 대화 안에서는 ReviewFlowBar가 같은 일을 하므로 숨김, 다른 대화에서는 누를 것이 있을 때만 (확인·수정 단계는 숨김)
 */
export const PrFlowBand: React.FC<PrFlowBandProps> = ({
  client,
  base,
  isWorkspace,
  root,
  onReview,
  onSend,
  installed,
}) => {
  const scope = useScope();
  const pr = useShipStatus(client, base, isWorkspace).view?.input.pr ?? null;
  const merged = pr?.state === "merged";
  const shown = pr !== null && (pr.state === "open" || pr.state === "draft" || merged);
  const skills = useReviewPrefs((state) => state.skills);
  const inReviewChat = useChatStore(
    (state) =>
      reviewPrOf(
        state.history?.firstPrompt ?? state.turns.find((turn) => turn.userText !== null)?.userText ?? null,
        skills,
      ) !== null,
  );
  const record = useReviewRecord(shown ? reviewRecordKeyOf(root, pr.number) : null);
  const view = prFlowViewOf(record, merged);
  // 확인·수정 단계는 리뷰 대화에서만 할 수 있어 다른 대화에서는 띄우지 않음
  const actionable = view.action !== null || view.skills.length > 0;

  return shown && !inReviewChat && actionable ? (
    <section
      data-component="PrFlowBand"
      aria-label="PR 리뷰 흐름"
      className="flex flex-col gap-1 rounded-lg bg-surface-sunken px-4 py-2 text-callout text-fg-secondary"
    >
      <div className="flex items-center gap-2">
        <Icon
          concept={merged ? "merged" : pr.state === "draft" ? "pullRequestDraft" : "pullRequest"}
          size={12}
          className="shrink-0"
        />
        <span className="text-fg numeric">PR #{pr.number}</span>
        <ol className="flex min-w-0 flex-1 flex-wrap items-center gap-1 text-caption">
          {view.steps.map((step, index) => (
            <li
              key={step.id}
              aria-current={step.state === "current" ? "step" : undefined}
              className={cn(
                "flex items-center gap-1",
                step.state === "current" && "font-semibold text-fg",
                step.state === "todo" && "text-fg-tertiary",
              )}
            >
              {index > 0 && <Icon concept="expand" size={12} className="text-fg-tertiary" />}
              {step.state === "done" && <Icon concept="checked" size={12} className="text-success" />}
              {step.label}
            </li>
          ))}
        </ol>
        {view.action && (
          <Button
            size="sm"
            variant="primary"
            onClick={() => (view.action?.kind === "review" ? onReview(pr) : openGitPanel(scope))}
          >
            {view.action.label}
          </Button>
        )}
      </div>
      <p className="pl-5 text-caption text-fg-tertiary">{view.label}</p>
      {view.skills.length > 0 && (
        <div className="flex flex-wrap gap-1 pl-4">
          <SkillLinkButtons links={view.skills} installed={installed} onSend={onSend} />
        </div>
      )}
    </section>
  ) : null;
};

import { useState } from "react";
import { FINISH_STEP_TEXT, type Plan } from "#shared/domain/plan.mts";
import type { PullRequestInfo } from "#shared/domain/pr.mts";
import { type Finding, fixesOf, needsReason } from "#shared/domain/task-review.mts";
import { Button } from "../../components/ui/Button.tsx";
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "../../components/ui/Menu.tsx";
import { cn } from "../../lib/cn.mts";
import { type WorkspaceClient, useTaskGitState } from "../../queries/fs.mts";
import { useChatStore } from "../../stores/chat.mts";
import { useRepoSettings } from "../../stores/repo-settings.mts";
import { useScope } from "../../stores/scope.mts";
import { Icon } from "../../theme/icons.tsx";
import { useChatTabs } from "../chat-tabs/chat-tabs.mts";
import { FindingsBoard, ReviewPlanPanel } from "../task/ReviewPanels.tsx";
import { attachedChatsOf, fixStepOf } from "./plan-checks.mts";
import {
  type ReviewRow,
  addReviewSkill,
  reviewRowOf,
  reviewSkillPlanOf,
  reviewTargetOf,
  sendReviewFixes,
  useReviewStarting,
} from "./plan-review.mts";

export type PlanReviewRowProps = {
  readonly plan: Plan;
  readonly planKey: string;
  readonly root: string;
  readonly update: (change: (plan: Plan) => Plan) => void;
  readonly client: WorkspaceClient;
  // 기준 브랜치 (바뀐 파일·보안 리뷰 판단)
  readonly base: string | null;
  // 원격에 아직 안 올린 커밋 수 (PR 리뷰 대상이 푸시된 HEAD인지)
  readonly unpushed: number;
  readonly pr: PullRequestInfo | null;
  // 더할 수 있는 리뷰 스킬 (설치된 스킬 이름)
  readonly skillNames: readonly string[];
  readonly onStartReview: () => void;
  readonly onError: (message: string) => void;
};

const TONE_CLASS: Record<ReviewRow["tone"], string> = {
  muted: "text-fg-tertiary",
  info: "text-info",
  warning: "text-warning",
  danger: "text-danger",
  success: "text-success",
};

const NEW_CHAT = "";

/**
 * 마무리 리뷰 행 (목업 24-11): [코드 리뷰] → 리뷰 중 · 스킬 n개 → 지적 판정 → 고칠 것을 고른 채팅으로
 */
export const PlanReviewRow: React.FC<PlanReviewRowProps> = ({
  plan,
  planKey,
  root,
  update,
  client,
  base,
  unpushed,
  pr,
  skillNames,
  onStartReview,
  onError,
}) => {
  const scope = useScope();
  const tabs = useChatTabs();
  const configured = useRepoSettings((state) => state.settings.reviewSkills);
  // Claude가 일하는 동안은 파일이 바뀔 때마다 git을 돌리지 않음 (끝나면 한 번)
  const chatRunning = useChatStore((state) => state.running);
  const { facts } = useTaskGitState(client, base, !chatRunning);
  const openPr = pr && (pr.state === "open" || pr.state === "draft") ? pr.number : null;
  const review = plan.review;
  const target = reviewTargetOf(openPr !== null, facts, unpushed);
  const starting = useReviewStarting((state) => state.keys.includes(planKey));
  const row = reviewRowOf(review, target, review?.chat ? tabs.ids.includes(review.chat) : false, starting);
  const [planOpen, setPlanOpen] = useState(false);
  // 판정 중이면 지적을 펼쳐 둠 (사람이 접으면 그대로)
  const [shown, setShown] = useState<boolean | null>(null);
  const findingsOpen = shown ?? row.state === "judging";
  const [dest, setDest] = useState(NEW_CHAT);
  const skills = reviewSkillPlanOf(configured, plan.extraSkills, facts);
  // 도는 중이면 그 리뷰가 쓰는 스킬 (모델 제안 포함)
  const shownSkills = review?.state === "running" ? review.skills : skills;
  const newChat = fixStepOf(plan);
  const attached = attachedChatsOf(plan, tabs.ids);
  const chosen = attached.find((chat) => chat.tab === dest) ?? null;
  const fixes = fixesOf(review).length;
  const blocked = (review?.findings ?? []).some(needsReason);

  const changeFinding = (id: string, change: (finding: Finding) => Finding): void =>
    update((current) =>
      current.review
        ? {
            ...current,
            review: { ...current.review, findings: current.review.findings.map((f) => (f.id === id ? change(f) : f)) },
          }
        : current,
    );
  const skip = (): void => {
    setPlanOpen(false);
    update((current) => ({
      ...current,
      review: {
        state: "skipped",
        round: current.review?.round ?? 0,
        chat: null,
        target,
        skills: [],
        findings: [],
        sentAt: null,
        pending: 0,
      },
    }));
  };
  const send = (): void =>
    void sendReviewFixes(
      scope,
      planKey,
      client,
      openPr,
      fixes > 0 ? (chosen ? { tab: chosen.tab } : { step: newChat.step }) : null,
      onError,
    ).then((sent) => sent || onError("Claude 연결을 기다리는 중입니다."));
  const start = (): void => {
    setPlanOpen(false);
    setShown(null);
    onStartReview();
  };

  return (
    <div data-component="PlanReviewRow" className="flex items-start gap-3 px-inset-panel py-1">
      <span className="flex h-control-sm w-10 shrink-0 items-center text-caption font-medium text-fg-secondary">
        {FINISH_STEP_TEXT.review}
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-h-control-sm items-center gap-2">
          {review && review.findings.length > 0 && review.state === "done" ? (
            <button
              type="button"
              aria-expanded={findingsOpen}
              onClick={() => setShown(!findingsOpen)}
              className="flex min-w-0 flex-1 items-center gap-1 self-stretch text-left"
            >
              <span className={cn("min-w-0 truncate text-caption numeric", TONE_CLASS[row.tone])}>{row.summary}</span>
              <Icon
                concept="expand"
                size={12}
                className={cn("shrink-0 text-fg-tertiary", findingsOpen ? "-rotate-90" : "rotate-90")}
              />
            </button>
          ) : (
            <span className={cn("min-w-0 flex-1 truncate text-caption numeric", TONE_CLASS[row.tone])}>
              {row.summary}
            </span>
          )}
          {/* 스킬 계획은 PR 리뷰에만 (원격이 없으면 직접 리뷰 한 턴이라 건너뛰기만) */}
          {(row.state === "none" || row.state === "skipped" || row.state === "running") &&
            (openPr !== null ? (
              <Button size="sm" variant="plain" aria-expanded={planOpen} onClick={() => setPlanOpen(!planOpen)}>
                {planOpen ? "접기" : "리뷰 스킬 바꾸기"}
              </Button>
            ) : (
              row.state === "none" && (
                <Button size="sm" variant="plain" onClick={skip}>
                  이번만 건너뛰기
                </Button>
              )
            ))}
          {row.action === "start" && (
            <Button size="sm" variant={row.state === "none" ? "secondary" : "plain"} onClick={start}>
              코드 리뷰
            </Button>
          )}
          {row.action === "rerun" && (
            <Button size="sm" variant="secondary" onClick={start}>
              다시 리뷰 받기
            </Button>
          )}
          {row.action === "rejudge" && (
            <Button
              size="sm"
              variant="plain"
              onClick={() => {
                setShown(true);
                update((current) =>
                  current.review ? { ...current, review: { ...current.review, sentAt: null } } : current,
                );
              }}
            >
              판정 다시 보기
            </Button>
          )}
        </div>
        {planOpen && (
          <ReviewPlanPanel
            skills={shownSkills}
            available={skillNames.filter((name) => !shownSkills.some((skill) => skill.name === name))}
            onAdd={(name) => addReviewSkill(scope, planKey, root, openPr, name)}
            onSkip={skip}
          />
        )}
        {findingsOpen && review && review.state === "done" && review.findings.length > 0 && (
          <div className="flex flex-col gap-2 pb-2">
            {row.state === "judging" ? (
              <>
                <FindingsBoard
                  findings={review.findings}
                  onVerdict={(id, verdict) => changeFinding(id, (finding) => ({ ...finding, verdict }))}
                  onReason={(id, reason) => changeFinding(id, (finding) => ({ ...finding, reason }))}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="primary" disabled={blocked} onClick={send}>
                    {fixes > 0 ? `고칠 것 ${fixes}개 보내기` : "판정 마치기"}
                  </Button>
                  {/* 보낼 곳: 기본은 새 채팅(마지막 진행·끝 단계에 붙임), 붙은 채팅도 고를 수 있음 (리뷰 채팅 제외) */}
                  {fixes > 0 && (
                    <Menu>
                      <MenuTrigger
                        aria-label="고칠 것 보낼 곳"
                        className="flex h-control-sm items-center gap-1 rounded-md bg-surface px-2 text-caption font-medium text-fg hover:bg-hover"
                      >
                        {chosen ? chosen.label : `새 채팅 · ${newChat.label}에 붙임`}
                        <Icon concept="expand" size={12} className="rotate-90 text-fg-tertiary" />
                      </MenuTrigger>
                      <MenuContent align="start">
                        <MenuRadioGroup
                          value={chosen?.tab ?? NEW_CHAT}
                          onValueChange={(value) => setDest(String(value))}
                        >
                          <MenuRadioItem value={NEW_CHAT}>새 채팅 · {newChat.label}에 붙임</MenuRadioItem>
                          {attached.map((chat) => (
                            <MenuRadioItem key={chat.tab} value={chat.tab}>
                              {chat.label}
                            </MenuRadioItem>
                          ))}
                        </MenuRadioGroup>
                      </MenuContent>
                    </Menu>
                  )}
                  {blocked && <span className="text-caption text-danger">중요 지적 기각은 이유가 필요해요</span>}
                </div>
              </>
            ) : (
              <FindingsBoard findings={review.findings} />
            )}
          </div>
        )}
      </div>
    </div>
  );
};

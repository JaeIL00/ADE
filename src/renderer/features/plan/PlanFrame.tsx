import { useEffect, useRef, useState } from "react";
import {
  FINISH_STEPS,
  FINISH_STEP_TEXT,
  type Plan,
  STEP_STATUSES,
  STEP_STATUS_TEXT,
  type StepId,
  type StepStatus,
  type Suggestion,
  acceptSuggestion,
  attachChat,
  beginPlan,
  chatStepOf,
  closePlan,
  detachRef,
  dismissSuggestion,
  newPlan,
  setStepStatus,
} from "#shared/domain/plan.mts";
import { AlertDialog } from "../../components/ui/AlertDialog.tsx";
import { Badge, badgeVariants } from "../../components/ui/Badge.tsx";
import { Button } from "../../components/ui/Button.tsx";
import {
  Menu,
  MenuContent,
  MenuGroupLabel,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "../../components/ui/Menu.tsx";
import { cn } from "../../lib/cn.mts";
import { useChatCommands } from "../../stores/chat-actions.mts";
import { useChatStore } from "../../stores/chat.mts";
import { planKeyOf, updatePlan, usePlan, usePlanReports } from "../../stores/plans.mts";
import { ChatScopeContext, type WorkspaceScope, useScope } from "../../stores/scope.mts";
import { Icon } from "../../theme/icons.tsx";
import type { PullRequestInfo } from "#shared/domain/pr.mts";
import type { WorkspaceClient } from "../../queries/fs.mts";
import type { AgentClient } from "../chat/use-chat-controller.mts";
import { type PlanDraft, PlanEditor } from "./PlanEditor.tsx";
import { type PlanReviewRowProps, PlanReviewRow } from "./PlanReviewRow.tsx";
import { PlanVerifyRow } from "./PlanVerifyRow.tsx";
import { PlanClosedBar } from "./PlanClosedBar.tsx";
import { attachStartedChat } from "./plan-chat.mts";
import { closePlanByHand } from "./plan-close.mts";
import { planLineOf, stepRowsOf } from "./plan-view.mts";

export type PlanFrameProps = {
  readonly agentClient: AgentClient | null;
  // 검사 명령을 Host에서 돌림 (검증 행)
  readonly client: WorkspaceClient;
  // 지금 돌리는 검사 명령 (Git 패널 [로컬 검증]과 같이 씀, 쉬는 중이면 null)
  readonly checking: readonly string[] | null;
  readonly onRunChecks: () => void;
  // 지금 브랜치의 PR (PR·병합 행), 없거나 모르면 null
  readonly pr: PullRequestInfo | null;
  // PR·병합 행 [PR 만들기]·[PR 수정]: Git 패널과 같은 길 (패널을 열고 시트)
  readonly onRequestPr: () => void;
  // PR·병합 행 [병합…]: Git 패널 병합 전 점검 카드와 같은 병합 시트 (병합할 길이 없으면 없음)
  readonly onMerge?: (() => void) | undefined;
  // 리뷰 행: 기준 브랜치 · 안 올린 커밋 수 · 더할 수 있는 리뷰 스킬 · [코드 리뷰] (Git 패널과 같은 길)
  readonly base: string | null;
  readonly unpushed: number;
  readonly skillNames: readonly string[];
  readonly onStartReview: () => void;
  readonly root: string;
  // 브랜치가 없으면(분리된 HEAD) 계획 없음
  readonly branch: string | null;
  // 지금 보이는 대화 탭 ("이 채팅")
  readonly activeChat: WorkspaceScope;
  // [이 단계로 새 채팅] (없으면 버튼을 숨김)
  readonly onOpenStepChat?: ((step: StepId) => void) | undefined;
  readonly onError: (message: string) => void;
};

const STATUS_TONE: Record<StepStatus, "neutral" | "accent" | "success"> = {
  waiting: "neutral",
  active: "accent",
  done: "success",
  skipped: "neutral",
};

const sectionLabel = "px-inset-panel pt-3 pb-1 text-caption font-semibold text-fg-tertiary";

/**
 * 작업 계획 (목업 24-04·24-05): 대화 열 맨 위 — 접힌 한 줄, 누르면 계획표 (대화 열의 45%까지)
 */
export const PlanFrame: React.FC<PlanFrameProps> = (props) => (
  <ChatScopeContext.Provider value={props.activeChat}>
    {/* 브랜치가 바뀌면 편집·펼침 상태를 새로 (다른 계획에 쓰지 않게) */}
    <PlanFrameBody key={props.branch ? planKeyOf(props.root, props.branch) : ""} {...props} />
  </ChatScopeContext.Provider>
);

const PlanFrameBody: React.FC<PlanFrameProps> = ({
  agentClient,
  client,
  checking,
  onRunChecks,
  pr,
  onRequestPr,
  onMerge,
  base,
  unpushed,
  skillNames,
  onStartReview,
  root,
  branch,
  activeChat,
  onOpenStepChat,
  onError,
}) => {
  const key = branch ? planKeyOf(root, branch) : null;
  const plan = usePlan(key);
  const scope = useScope();
  // 개요·레일에 보일 계획 줄 (닫힌 계획·계획 없음은 null)
  const lineKey = JSON.stringify(plan && plan.closedAt === null ? planLineOf(plan, null) : null);
  useEffect(() => {
    const line = JSON.parse(lineKey) as ReturnType<typeof planLineOf> | null;
    usePlanReports.setState({
      [scope.id]: line && {
        goal: line.goal.slice(0, 200),
        where: line.where.slice(0, 120),
        suggestions: line.suggestions,
      },
    });
  }, [lineKey, scope.id]);
  const session = useChatStore((state) => state.session?.id ?? state.resumed?.sessionId ?? null);
  // 이미 시작한(또는 다시 연) 채팅은 맥락을 다음 메시지로, 시작 전 채팅은 첫 메시지의 시스템 프롬프트로
  const started = useChatStore((state) => state.session !== null || state.turns.length > 0);
  const commands = useChatCommands((state) => state.commands);
  // 펼침은 사람이 정함 (자동으로 펼치지 않음)
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  // 사람이 펼치거나 접은 뒤 키보드 포커스를 새로 생긴 버튼으로
  const [focusTarget, setFocusTarget] = useState<"line" | "sheet" | null>(null);

  const update = (change: (plan: Plan) => Plan): void => {
    key && updatePlan(key, (current) => current && change(current));
  };
  const here = { tab: activeChat.id, session };
  // 이 채팅을 단계에 붙이거나 옮김 (목업 24-07): 옛 링크는 세션으로 찾은 것까지 떼고 하나만
  const attach = (step: StepId): void => {
    key &&
      (!started
        ? updatePlan(key, (current) => current && attachChat(detachRef(current, here), activeChat.id, step))
        : commands
          ? void attachStartedChat(key, here, step, commands.send)
          : onError("Claude 연결을 기다리는 중입니다."));
  };
  // 연결이 없거나 실패하면 빈 초안 (편집기가 직접 적으라고 알림)
  const requestDraft = async (goal: string): Promise<PlanDraft> => {
    const result = agentClient
      ? await agentClient.request("plan.draft", { cwd: root, goal: goal.slice(0, 2000) }, { timeoutMs: 60_000 })
      : null;
    return result?.ok ? result.value : { steps: [], decisions: [] };
  };

  return !key || !branch || !plan ? null : plan.closedAt !== null ? (
    // 병합으로 닫힌 계획 (취소한 초안·[나중에]로 접은 안내는 그리지 않음)
    !plan.draft && !plan.closedNoticeSeen ? (
      <PlanClosedBar
        plan={plan}
        root={root}
        branch={branch}
        client={client}
        // 닫힌 계획은 원장에 남아 있어 덮어써도 됨
        onNewPlan={() => updatePlan(key, () => newPlan("", Date.now()))}
        onLater={() => update((current) => ({ ...current, closedNoticeSeen: true }))}
      />
    ) : null
  ) : plan.draft || editing ? (
    <PlanEditor
      plan={plan}
      update={update}
      requestDraft={requestDraft}
      // 초안에 붙은 채팅("이 대화를 계획으로")은 시작할 때의 첫 단계로 (리뷰·PR 채팅은 그대로)
      onStart={() => update(beginPlan)}
      onClose={() => (plan.draft ? update((current) => closePlan(current, Date.now())) : setEditing(false))}
    />
  ) : open ? (
    <PlanSheet
      plan={plan}
      planKey={key}
      here={here}
      update={update}
      client={client}
      checking={checking}
      onRunChecks={onRunChecks}
      pr={pr}
      onRequestPr={onRequestPr}
      onMerge={onMerge}
      onClosePlan={() => closePlanByHand(root, branch, base)}
      review={{ root, base, unpushed, skillNames, onStartReview }}
      onError={onError}
      focus={focusTarget === "sheet"}
      onCollapse={() => {
        setOpen(false);
        setFocusTarget("line");
      }}
      onEdit={() => setEditing(true)}
      onOpenStepChat={onOpenStepChat}
    />
  ) : (
    <PlanLineBar
      plan={plan}
      here={here}
      focus={focusTarget === "line"}
      onAttach={attach}
      onDetach={() => update((current) => detachRef(current, here))}
      onExpand={() => {
        setOpen(true);
        setFocusTarget("sheet");
      }}
    />
  );
};

type Here = { readonly tab: string; readonly session: string | null };

// 접힌 계획 줄 (목업 24-04·24-06): 목표 · 지금 단계 · 이 채팅, 제안이 있으면 글자 칩
type PlanLineBarProps = {
  readonly plan: Plan;
  readonly here: Here;
  // 접은 직후: 이 줄에 포커스
  readonly focus: boolean;
  readonly onAttach: (step: StepId) => void;
  readonly onDetach: () => void;
  readonly onExpand: () => void;
};

const PlanLineBar: React.FC<PlanLineBarProps> = ({ plan, here, focus, onAttach, onDetach, onExpand }) => {
  const chatStep = chatStepOf(plan, here);
  const line = planLineOf(plan, chatStep);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    focus && ref.current?.focus();
    // 처음 그릴 때만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div
      data-component="PlanLine"
      className="flex h-bar-sm w-full shrink-0 items-center gap-2 border-b border-separator bg-surface-sunken pr-inset-panel"
    >
      <button
        ref={ref}
        type="button"
        aria-expanded={false}
        onClick={onExpand}
        className="flex min-w-0 flex-1 items-center gap-2 self-stretch pl-inset-panel text-left hover:bg-hover"
      >
        <span className="max-w-1/2 shrink-0 truncate text-caption font-semibold text-fg">{line.goal}</span>
        <span aria-hidden className="text-caption text-fg-tertiary">
          ·
        </span>
        <span className="min-w-0 truncate text-caption text-fg-secondary">{line.where}</span>
        <span className="min-w-2 flex-1" />
        {line.suggestions > 0 && <Badge tone="warning">Claude 제안 {line.suggestions}</Badge>}
      </button>
      {/* 이 채팅의 단계: 계획 밖이면 중립색 사실 표시 + 붙이기, 붙었으면 옮기기·떼기 */}
      <Menu>
        <MenuTrigger
          className={cn(
            "flex h-control-sm shrink-0 items-center gap-1 rounded-md px-1 text-caption font-medium whitespace-nowrap hover:bg-hover",
            chatStep ? "text-accent" : "text-fg-tertiary",
          )}
        >
          {line.chat}
          {chatStep === null && <span className="text-accent">· 단계에 붙이기</span>}
        </MenuTrigger>
        <MenuContent align="end">
          <MenuGroupLabel>단계 선택</MenuGroupLabel>
          <MenuRadioGroup
            value={chatStep ?? ""}
            onValueChange={(step) => step !== chatStep && onAttach(step as StepId)}
          >
            {plan.steps.map((step, index) => (
              <MenuRadioItem key={step.id} value={step.id}>
                <span className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 truncate">
                    {index + 1} {step.name}
                  </span>
                  <Badge tone={STATUS_TONE[step.status]}>{STEP_STATUS_TEXT[step.status]}</Badge>
                </span>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
          {chatStep !== null && (
            <>
              <MenuSeparator />
              <MenuItem inset onClick={onDetach}>
                떼기
              </MenuItem>
            </>
          )}
        </MenuContent>
      </Menu>
      <button
        type="button"
        aria-hidden
        tabIndex={-1}
        onClick={onExpand}
        className="flex h-control-sm shrink-0 items-center rounded-md px-1 hover:bg-hover"
      >
        <Icon concept="expand" size={12} className="rotate-90 text-fg-tertiary" />
      </button>
    </div>
  );
};

type PlanSheetProps = {
  readonly plan: Plan;
  readonly planKey: string;
  readonly here: Here;
  readonly update: (change: (plan: Plan) => Plan) => void;
  readonly client: WorkspaceClient;
  readonly checking: readonly string[] | null;
  readonly onRunChecks: () => void;
  readonly pr: PullRequestInfo | null;
  readonly onRequestPr: () => void;
  readonly onMerge: (() => void) | undefined;
  // [계획 닫기] 확인 (원장에 병합 없이 닫은 기록)
  readonly onClosePlan: () => void;
  readonly review: Pick<PlanReviewRowProps, "root" | "base" | "unpushed" | "skillNames" | "onStartReview">;
  readonly onError: (message: string) => void;
  // 펼친 직후: 접기 버튼에 포커스
  readonly focus: boolean;
  readonly onCollapse: () => void;
  readonly onEdit: () => void;
  readonly onOpenStepChat: ((step: StepId) => void) | undefined;
};

// 펼친 계획표 (목업 24-05): 단계 행 · 제안 행 · 마무리 · 확정 사항, 넘치면 안에서 스크롤
const PlanSheet: React.FC<PlanSheetProps> = ({
  plan,
  planKey,
  here,
  update,
  client,
  checking,
  onRunChecks,
  pr,
  onRequestPr,
  onMerge,
  onClosePlan,
  review,
  onError,
  focus,
  onCollapse,
  onEdit,
  onOpenStepChat,
}) => {
  const [closing, setClosing] = useState(false);
  const collapseRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    focus && collapseRef.current?.focus();
    // 처음 그릴 때만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const rows = stepRowsOf(plan, here);
  const stepIds = new Set(plan.steps.map((s) => s.id));
  // 단계에 딸린 제안은 그 행 밑, 나머지(확정 사항 제안)는 단계 목록 끝
  const loose = plan.suggestions.filter((s) => s.step === null || !stepIds.has(s.step));
  const first = plan.suggestions[0]?.id ?? null;
  const finishes = FINISH_STEPS.filter((f) => !plan.hiddenFinish.includes(f));
  const suggestionRow = (s: Suggestion): React.ReactNode => (
    <SuggestionRow
      key={s.id}
      suggestion={s}
      // 사람이 정할 일이 여럿이면 첫 제안만 강조
      primary={s.id === first}
      onAccept={() => update((current) => acceptSuggestion(current, s.id))}
      onDismiss={() => update((current) => dismissSuggestion(current, s.id))}
    />
  );
  return (
    <section
      data-component="PlanFrame"
      aria-label="작업 계획"
      className="flex max-h-(--plan-sheet-max-h) shrink-0 flex-col border-b border-separator bg-surface-sunken"
    >
      <div className="flex h-bar-md shrink-0 items-center gap-3 px-inset-panel">
        <Icon concept="plan" size={16} className="text-accent" />
        <h3 className="min-w-0 flex-1 truncate text-callout font-semibold text-fg" title={plan.goal}>
          {plan.goal.split("\n")[0]}
        </h3>
        <Button size="sm" variant="plain" onClick={onEdit}>
          단계 고치기
        </Button>
        <Button size="sm" variant="plain" className="text-fg-tertiary" onClick={() => setClosing(true)}>
          계획 닫기
        </Button>
        <Button ref={collapseRef} size="sm" variant="plain" aria-label="계획표 접기" aria-expanded onClick={onCollapse}>
          <Icon concept="expand" size={12} className="-rotate-90" />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-2">
        <ol aria-label="단계">
          {rows.map((row) => (
            <li key={row.id}>
              <div
                className={cn(
                  "flex items-start gap-3 px-inset-panel py-2",
                  row.status === "active" && "bg-accent-subtle",
                )}
              >
                <span className="w-6 shrink-0 font-mono text-caption leading-6 text-fg-tertiary">{row.number}</span>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className={cn("truncate text-callout text-fg", row.status === "active" && "font-semibold")}>
                    {row.name}
                  </span>
                  {(row.chats || row.summary) && (
                    <span className="truncate text-caption text-fg-tertiary">
                      {[row.chats, row.summary].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </div>
                {/* 상태는 사람이 바꿈: 글자+색 배지를 눌러 고름 */}
                <Menu>
                  <MenuTrigger
                    aria-label={`${row.number}단계 상태: ${row.statusText}`}
                    className={cn(badgeVariants({ tone: STATUS_TONE[row.status] }), "cursor-default")}
                  >
                    {row.statusText}
                  </MenuTrigger>
                  <MenuContent align="end">
                    <MenuRadioGroup
                      value={row.status}
                      onValueChange={(next) => update((current) => setStepStatus(current, row.id, next as StepStatus))}
                    >
                      {STEP_STATUSES.map((status) => (
                        <MenuRadioItem key={status} value={status}>
                          {STEP_STATUS_TEXT[status]}
                        </MenuRadioItem>
                      ))}
                    </MenuRadioGroup>
                  </MenuContent>
                </Menu>
                {row.canOpenChat && onOpenStepChat && (
                  <Button size="sm" variant="plain" onClick={() => onOpenStepChat(row.id)}>
                    이 단계로 새 채팅
                  </Button>
                )}
              </div>
              {plan.suggestions.filter((s) => s.step === row.id).map(suggestionRow)}
            </li>
          ))}
        </ol>
        {loose.map(suggestionRow)}
        {finishes.length > 0 && (
          <div className="border-t border-separator">
            <div className={sectionLabel}>마무리</div>
            {finishes.map((finish) =>
              finish === "verify" ? (
                <PlanVerifyRow
                  key={finish}
                  plan={plan}
                  planKey={planKey}
                  update={update}
                  client={client}
                  checking={checking}
                  onRunChecks={onRunChecks}
                  onError={onError}
                />
              ) : finish === "review" ? (
                <PlanReviewRow
                  key={finish}
                  plan={plan}
                  planKey={planKey}
                  update={update}
                  client={client}
                  pr={pr}
                  onError={onError}
                  {...review}
                />
              ) : (
                <ShipRow key={finish} pr={pr} onRequestPr={onRequestPr} onMerge={onMerge} />
              ),
            )}
          </div>
        )}
        <div className="flex items-baseline gap-3 border-t border-separator px-inset-panel pt-3">
          <span className="shrink-0 text-caption font-semibold text-fg-tertiary">확정 사항</span>
          <span className="min-w-0 flex-1 text-caption text-fg-secondary">
            {plan.decisions.length ? plan.decisions.join(" · ") : "없음"}
          </span>
          <Button size="sm" variant="plain" onClick={onEdit}>
            고치기
          </Button>
        </div>
      </div>
      <AlertDialog
        open={closing}
        onOpenChange={setClosing}
        title="계획을 닫을까요?"
        description="이 작업 공간의 계획표가 사라지고 새 계획을 만들 수 있어요. 채팅과 코드 변경은 그대로 남아요."
        confirmLabel="계획 닫기"
        onConfirm={() => {
          onClosePlan();
          // 다음 계획은 접힌 채로 시작
          onCollapse();
        }}
      />
    </section>
  );
};

type SuggestionRowProps = {
  readonly suggestion: Suggestion;
  readonly primary: boolean;
  readonly onAccept: () => void;
  readonly onDismiss: () => void;
};

// Claude 제안 한 줄 (목업 24-06): 사람이 눌러야 반영
const SuggestionRow: React.FC<SuggestionRowProps> = ({ suggestion, primary, onAccept, onDismiss }) => (
  <div className="flex items-center gap-3 border-t border-separator bg-warning-subtle px-inset-panel py-2">
    <Icon concept="aiGenerate" size={12} className="text-warning" />
    <span className="min-w-0 flex-1 text-callout text-fg-secondary">
      {suggestion.kind === "done"
        ? `Claude 제안: 끝난 것 같아요 · ${suggestion.text}`
        : `Claude 제안: 확정 사항에 더하기 · ${suggestion.text}`}
    </span>
    <Button size="sm" variant={primary ? "primary" : "plain"} onClick={onAccept}>
      {suggestion.kind === "done" ? "끝으로" : "더하기"}
    </Button>
    <Button size="sm" variant="plain" onClick={onDismiss}>
      아니요
    </Button>
  </div>
);

// PR·병합 행 (목업 24-10·24-12): PR이 없으면 [PR 만들기], 열려 있으면 번호와 [PR 수정], 병합할 길이 있으면 [병합…]
const ShipRow: React.FC<{
  readonly pr: PullRequestInfo | null;
  readonly onRequestPr: () => void;
  readonly onMerge: (() => void) | undefined;
}> = ({ pr, onRequestPr, onMerge }) => {
  const open = pr !== null && (pr.state === "open" || pr.state === "draft");
  const merged = pr?.state === "merged";
  return (
    <div className="flex items-center gap-3 px-inset-panel py-1">
      <span className="w-10 shrink-0 text-caption font-medium text-fg-secondary">{FINISH_STEP_TEXT.ship}</span>
      <span className={cn("min-w-0 flex-1 truncate text-caption", open || merged ? "text-fg" : "text-fg-tertiary")}>
        {open ? `PR #${pr.number}` : merged ? `PR #${pr.number} 병합됨` : "아직"}
      </span>
      {!merged && (
        <Button size="sm" variant="plain" onClick={onRequestPr}>
          {open ? "PR 수정" : "PR 만들기"}
        </Button>
      )}
      {!merged && onMerge && (
        <Button size="sm" variant="secondary" onClick={onMerge}>
          병합…
        </Button>
      )}
    </div>
  );
};

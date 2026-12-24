import {
  FINISH_STEPS,
  FINISH_STEP_TEXT,
  type FinishStep,
  type Plan,
  type PlanStep,
  STEP_STATUS_TEXT,
  type StepId,
  type Suggestion,
  currentStepOf,
  isLinkOf,
  parseStepBlock,
} from "#shared/domain/plan.mts";

// 계획 줄·계획표 표시 모델 (목업 24-04·24-05)

export type PlanLine = {
  readonly goal: string;
  readonly where: string;
  readonly chat: string;
  readonly suggestions: number;
};

export type StepRow = {
  readonly id: StepId;
  readonly number: number;
  readonly name: string;
  readonly status: PlanStep["status"];
  readonly statusText: string;
  // "채팅 1, 채팅 2 · 이 채팅" (plan.chats 순서로 번호)
  readonly chats: string;
  readonly summary: string | null;
  readonly canOpenChat: boolean;
};

const finishOf = (step: StepId | null): FinishStep | null => FINISH_STEPS.find((f) => f === step) ?? null;

const stepLabel = (plan: Plan, step: StepId): string | null => {
  const found = plan.steps.find((s) => s.id === step);
  const finish = finishOf(step);
  return found ? `${plan.steps.indexOf(found) + 1} ${found.name}` : finish ? FINISH_STEP_TEXT[finish] : null;
};

/**
 * 접힌 계획 줄 한 줄
 * @param chatStep - 지금 채팅이 붙은 단계 (계획 밖이면 null)
 */
export const planLineOf = (plan: Plan, chatStep: StepId | null): PlanLine => {
  const current = currentStepOf(plan);
  // shortcut: 마무리 단계 진행 상태가 아직 없어 보이는 첫 마무리 단계를 보임, 검사·리뷰·PR 상태가 생기면 그것으로
  const finish = FINISH_STEPS.find((f) => !plan.hiddenFinish.includes(f));
  const where = current
    ? `${plan.steps.indexOf(current) + 1}/${plan.steps.length} ${current.name}`
    : finish
      ? `마무리 · ${FINISH_STEP_TEXT[finish]}`
      : "마무리";
  const label = chatStep === null ? null : stepLabel(plan, chatStep);
  return {
    goal: plan.goal.split("\n")[0] ?? "",
    where,
    chat: chatStep !== null && chatStep === current?.id ? "이 채팅" : `이 채팅: ${label ?? "계획 밖"}`,
    suggestions: plan.suggestions.length,
  };
};

/**
 * 펼친 계획표의 사용자 단계 행
 * @param here - 지금 채팅 (탭 id·세션 id)
 */
export const stepRowsOf = (plan: Plan, here: { tab: string; session: string | null }): readonly StepRow[] =>
  plan.steps.map((step, index) => {
    const linked = plan.chats.map((chat, n) => ({ chat, n })).filter(({ chat }) => chat.step === step.id);
    const isHere = linked.some(({ chat }) => isLinkOf(chat, here));
    const names = linked.map(({ n }) => `채팅 ${n + 1}`).join(", ");
    return {
      id: step.id,
      number: index + 1,
      name: step.name,
      status: step.status,
      statusText: STEP_STATUS_TEXT[step.status],
      chats: isHere ? `${names} · 이 채팅` : names,
      summary: step.summary,
      // 아직 할 단계에 붙은 채팅이 없을 때만
      canOpenChat: (step.status === "waiting" || step.status === "active") && linked.length === 0,
    };
  });

// 맥락 문구 종류: 마무리의 리뷰 단계는 목표·확정 사항만 (작성자 대화 내용 없이)
export const briefKindOf = (step: StepId): "step" | "review" => (step === "review" ? "review" : "step");

/**
 * 이 탭 링크에 맥락 문구 기록 (새로 시작하는 대화라 세션은 다시 이음)
 * @param sentAt - 대화에 넘긴 시각 (아직 안 넘겼으면 null)
 */
export const withBrief = (plan: Plan, tab: string, brief: string | null, sentAt: number | null): Plan => ({
  ...plan,
  chats: plan.chats.map((c) => (c.tab === tab ? { ...c, brief, sentAt, session: null } : c)),
});

/**
 * 첫 메시지 위 "작업 맥락" 블록 문구 (목업 24-08): 이 대화가 시스템 프롬프트로 받은 것만
 * @returns 받은 맥락이 없으면 null
 */
export const contextBriefOf = (plan: Plan | null, here: { tab: string; session: string | null }): string | null => {
  // 같은 탭에서 연 다른 대화는 맥락을 받지 않았음 (isLinkOf)
  const link = plan?.chats.find((c) => isLinkOf(c, here));
  return link?.brief && link.sentAt !== null ? link.brief : null;
};

/**
 * Claude 제안을 읽을 턴: 이 화면에서 완료로 끝난 마지막 턴 (읽은 턴·다시 연 지난 기록은 빼고)
 * @param restored - 앞쪽의 지난 기록 턴 수 (resumed.turnCount)
 */
export const suggestionTurnOf = <T extends { readonly id: string; readonly end: { readonly ending: string } | null }>(
  turns: readonly T[],
  restored: number,
  seen: ReadonlySet<string>,
): T | null => {
  const last = turns.at(-1);
  return last && turns.length > restored && last.end?.ending === "completed" && !seen.has(last.id) ? last : null;
};

// Claude 답의 ade-step 블록 → 제안 (끝은 그 채팅의 단계, 확정 사항은 단계 없이)
export const stepSuggestionOf = (chat: string, step: StepId, text: string): Omit<Suggestion, "id"> | null => {
  const block = parseStepBlock(text);
  // 마무리 단계는 끝 상태가 없어 끝 제안을 받지 않음
  return block === null || ("done" in block && FINISH_STEPS.some((f) => f === step))
    ? null
    : "done" in block
      ? { chat, kind: "done", step, text: block.summary }
      : { chat, kind: "decision", step: null, text: block.decision };
};

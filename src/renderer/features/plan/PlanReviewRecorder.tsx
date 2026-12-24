import { useEffect } from "react";
import { parseFindings } from "#shared/domain/task-review.mts";
import { type ChatTurn, useChatStore } from "../../stores/chat.mts";
import { planKeyOf, updatePlan, usePlan } from "../../stores/plans.mts";
import { useChatScope } from "../../stores/scope.mts";
import { findingsAnswerOf } from "./plan-review.mts";

// 끝난 턴의 지적 목록 요청과 답
const findingsOf = (turn: ChatTurn | undefined): ReturnType<typeof findingsAnswerOf> =>
  turn?.end ? findingsAnswerOf(turn) : null;

/**
 * 계획 리뷰 지적 기록 (화면 없음, 목업 24-11): 리뷰 채팅에서 지적 목록 요청이 끝나면 답의 블록을 plan.review 지적으로
 * 대화 탭마다 하나 (plan.review.chat인 탭만 반응). 스킬 턴의 실패는 넘기고, 지적 목록 턴이 실패하면 "읽지 못함"
 */
export const PlanReviewRecorder: React.FC<{ readonly root: string; readonly branch: string | null }> = ({
  root,
  branch,
}) => {
  const chat = useChatScope().id;
  const key = branch ? planKeyOf(root, branch) : null;
  const review = usePlan(key)?.review ?? null;
  const mine = review?.state === "running" && review.chat === chat;
  const running = useChatStore((state) => state.running);
  // 원시값만 골라 스트리밍마다 새 객체로 다시 그리지 않게
  const ending = useChatStore(
    (state) => (findingsOf(state.turns.at(-1)) ? state.turns.at(-1)?.end?.ending : null) ?? null,
  );
  const text = useChatStore((state) => findingsOf(state.turns.at(-1))?.text ?? null);
  const requests = useChatStore((state) => findingsOf(state.turns.at(-1))?.requests ?? 0);
  // 같은 글의 지적 목록이 연달아 와도 턴마다 반응
  const at = useChatStore((state) => state.turns.length);

  useEffect(() => {
    const findings = mine && !running && ending === "completed" && text !== null ? parseFindings(text) : null;
    mine &&
      !running &&
      ending !== null &&
      key &&
      updatePlan(key, (plan) =>
        plan?.review
          ? {
              ...plan,
              review:
                findings && plan.review.pending > requests
                  ? // 도는 중 더한 스킬의 지적 목록이 더 올 차례 (마지막 목록이 대화 전체를 합침)
                    { ...plan.review, pending: plan.review.pending - requests }
                  : findings
                    ? {
                        ...plan.review,
                        state: "done",
                        round: plan.review.round + 1,
                        findings,
                        sentAt: null,
                        pending: 0,
                      }
                    : { ...plan.review, state: "unreadable", pending: 0 },
            }
          : plan,
      );
  }, [mine, running, ending, text, requests, at, key]);

  return null;
};

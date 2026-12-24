import { ThinkingPulse } from "../../components/ui/ThinkingPulse.tsx";
import { useChatStore } from "../../stores/chat.mts";
import { Icon } from "../../theme/icons.tsx";

export type RunState = "waiting" | "retrying" | "working";

/**
 * 실행 상태 (헤더·대화 목록): 사용자 답 대기 > API 재시도 대기 > 작업 중
 * 모션(Thinking Pulse)은 Claude가 실제로 일할 때만 — 기다리는 동안 움직이면 생각 중인 것으로 읽힘 (P5)
 */
export const runStateOf = (waitingForUser: boolean, retrying: boolean): RunState =>
  waitingForUser ? "waiting" : retrying ? "retrying" : "working";

// 지금 실행 상태 (승인·질문 대기는 대화 개요 attentionOf와 같은 기준)
const useRunState = (): RunState =>
  useChatStore((state) =>
    runStateOf(
      state.approvals.some((approval) => approval.status === "pending") ||
        state.questions.some((question) => question.status === "pending"),
      state.retry !== null,
    ),
  );

/**
 * 실행 상태 표시: 작업 중이면 Thinking Pulse, 승인·질문을 기다리면 정지된 승인 아이콘,
 * API 재시도를 기다리면 정지된 재시도 아이콘 (목업 05-08: 생각 중이 아님을 구분)
 */
export const RunStatus: React.FC = () => {
  const state = useRunState();
  return state === "waiting" ? (
    <span role="status" aria-label="응답 대기" data-status="waiting" className="flex shrink-0 text-accent">
      <Icon concept="approvalNeeded" size={12} />
    </span>
  ) : state === "retrying" ? (
    <span role="status" aria-label="API 재시도 대기" data-status="retrying" className="flex shrink-0 text-warning">
      <Icon concept="restart" size={12} />
    </span>
  ) : (
    <ThinkingPulse label="실행 중" />
  );
};

import { ThinkingPulse } from "../../components/ui/ThinkingPulse.tsx";
import { Tooltip } from "../../components/ui/Tooltip.tsx";
import { cn } from "../../lib/cn.mts";
import { useChatStore } from "../../stores/chat.mts";
import { Icon, type IconConcept } from "../../theme/icons.tsx";
import { type CapsuleStatus, capsuleStatusOf } from "./preview-model.mts";

// 상태마다 문구·아이콘·색 (설계 3.5, 응답 중은 ThinkingPulse)
const LOOKS: Readonly<
  Record<CapsuleStatus, { readonly label: string; readonly icon: IconConcept | null; readonly tone: string }>
> = {
  approval: { label: "승인 필요", icon: "approvalNeeded", tone: "text-warning" },
  question: { label: "질문 있음", icon: "question", tone: "text-info" },
  error: { label: "오류", icon: "resultFailed", tone: "text-danger" },
  running: { label: "응답 중", icon: null, tone: "text-fg" },
  done: { label: "완료", icon: "resultSuccess", tone: "text-success" },
  idle: { label: "대화", icon: "sessions", tone: "text-fg-secondary" },
};

type OverlayCapsuleProps = {
  // 마지막 턴이 끝난 시각 ("완료" 3초)
  readonly doneAt: number | null;
  readonly now: number;
  readonly onOpen: () => void;
};

/**
 * 접힌 겹친 대화 캡슐 (설계 3.5): 활성 대화 탭 상태 하나, 누르면 펼침
 */
export const OverlayCapsule: React.FC<OverlayCapsuleProps> = ({ doneAt, now, onOpen }) => {
  const running = useChatStore((state) => state.running);
  const approvals = useChatStore((state) => state.approvals);
  const questions = useChatStore((state) => state.questions);
  const error = useChatStore((state) => state.error);
  const status = capsuleStatusOf({ running, approvals, questions, error }, doneAt, now);
  const look = LOOKS[status];
  return (
    <Tooltip label="대화 펼치기" shortcut="preview.toggleChat">
      <button
        type="button"
        data-component="OverlayCapsule"
        data-status={status}
        aria-label={`대화 펼치기 · ${look.label}`}
        onClick={onOpen}
        className={cn(
          "absolute right-4 bottom-4 z-10 flex h-control-md items-center gap-2 rounded-full border border-separator-strong bg-surface-raised px-4 text-callout elevation-sm",
          "hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent",
          look.tone,
        )}
      >
        {look.icon ? <Icon concept={look.icon} size={12} /> : <ThinkingPulse />}
        <span>{look.label}</span>
      </button>
    </Tooltip>
  );
};

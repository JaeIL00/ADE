import { useVirtualizer } from "@tanstack/react-virtual";
import { useRef } from "react";
import { useChatActions } from "../../stores/chat-actions.mts";
import { useChatStore } from "../../stores/chat.mts";
import { ApprovalDock } from "../chat/ApprovalCard.tsx";
import { AssistantTurn } from "../chat/AssistantTurn.tsx";
import { QuestionDock } from "../chat/QuestionCard.tsx";
import { latestSignalOf } from "../chat/history-window.mts";
import { useFollowScroll } from "../chat/use-follow-scroll.mts";

// 턴 높이 첫 추정 (대화 패널과 같음)
const ESTIMATED_TURN = 160;

/**
 * 그리드 칸의 실시간 대화 (설계 v0.4 4.7): 그 작업 공간 범위의 대화를 그대로 — 입력창 없이, 승인·질문은 칸에서
 * 바닥이면 새 내용을 따라 내려가고 위로 올리면 멈춤 (대화 패널과 같은 규칙)
 * @param lastText - 대화가 아직 없을 때 보일 마지막 응답 한 줄 (Host 상태 요약)
 */
export const ChatCell: React.FC<{ readonly lastText: string | null }> = ({ lastText }) => {
  const turns = useChatStore((state) => state.turns);
  const running = useChatStore((state) => state.running);
  const approvals = useChatStore((state) => state.approvals);
  const questions = useChatStore((state) => state.questions);
  const resumedCount = useChatStore((state) => state.resumed?.turnCount ?? 0);
  const decide = useChatActions((state) => state.decide);
  const answer = useChatActions((state) => state.answer);
  const scrollRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Virtual은 매 렌더 새 함수를 반환하는 것이 정상
  const virtualizer = useVirtualizer({
    count: turns.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ESTIMATED_TURN,
    getItemKey: (index) => turns[index]?.id ?? index,
    overscan: 2,
  });
  const contentSignal = useChatStore((state) => latestSignalOf(state.turns));
  const follow = useFollowScroll(scrollRef, virtualizer.getTotalSize(), turns.at(-1)?.id ?? null, contentSignal);
  return (
    <div data-component="ChatCell" className="flex min-h-0 flex-1 flex-col">
      {turns.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-1 px-inset-card text-center">
          <span className="text-callout text-fg-tertiary">아직 대화가 없습니다</span>
          {lastText && <span className="line-clamp-2 text-caption text-fg-secondary">“{lastText}”</span>}
        </div>
      ) : (
        <div
          ref={scrollRef}
          data-component="ChatCellScroll"
          onScroll={follow.onScroll}
          className="relative min-h-0 flex-1 overflow-y-auto"
        >
          <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map((item) => {
              const turn = turns[item.index];
              return turn ? (
                <div
                  key={turn.id}
                  ref={virtualizer.measureElement}
                  data-index={item.index}
                  className="absolute inset-x-0 px-inset-card"
                  style={{ transform: `translateY(${item.start}px)` }}
                >
                  <AssistantTurn
                    turn={turn}
                    streaming={running && item.index === turns.length - 1}
                    restored={item.index < resumedCount}
                  />
                </div>
              ) : null;
            })}
          </div>
        </div>
      )}
      {(questions.length > 0 || approvals.length > 0) && (
        <div className="flex shrink-0 flex-col gap-stack-xs px-inset-card pb-inset-card">
          <QuestionDock questions={questions} onAnswer={(question, value) => answer?.(question.requestId, value)} />
          <ApprovalDock approvals={approvals} onDecide={(approval, value) => decide?.(approval.requestId, value)} />
        </div>
      )}
    </div>
  );
};

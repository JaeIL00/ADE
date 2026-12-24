import { useEffect, useState } from "react";
import { ThinkingPulse } from "../../components/ui/ThinkingPulse.tsx";
import type { QueuedMessage } from "../../stores/chat.mts";
import { UserMessage } from "./AssistantTurn.tsx";

// 경과 초를 보이기 시작하는 때 (짧으면 숫자가 깜빡이기만 함)
const ELAPSED_AFTER_S = 3;

// 보낸 뒤 흐른 초
const useElapsedSeconds = (): number => {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  return seconds;
};

/**
 * 세션 준비 중 (목업 01 SessionInit): 첫 메시지를 보낸 뒤 Claude Code가 세션을 시작(system/init)할 때까지
 * 보낸 메시지를 대화에 바로 보이고 그 아래 준비 상태 — 예전엔 빈 대화 안내가 그대로라 보내지 않은 듯 보였음
 * SDK는 init 전 단계(MCP 연결 등)를 알리지 않아 단계 목록은 지어내지 않고 한 줄로 (P5)
 */
export const SessionStarting: React.FC<{ readonly queued: readonly QueuedMessage[] }> = ({ queued }) => {
  const seconds = useElapsedSeconds();
  return (
    <div data-component="SessionStarting" className="min-h-0 flex-1 overflow-y-auto px-inset-content">
      <div className="mx-auto flex w-full max-w-(--prose-w) flex-col gap-stack-md py-stack-md">
        {queued.map((message, index) => (
          <UserMessage key={index} text={message.text} attachments={message.attachments} />
        ))}
        <div data-component="SessionInit" role="status" className="flex flex-col gap-1">
          <p className="flex items-center gap-2 text-callout text-fg">
            <ThinkingPulse />
            세션 준비 중
            {seconds >= ELAPSED_AFTER_S && <span className="text-caption text-fg-tertiary numeric">{seconds}초</span>}
          </p>
          <p className="text-caption text-fg-tertiary">
            Claude Code를 시작하고 프로젝트 설정·MCP 서버를 불러오는 중입니다. 준비되면 바로 답합니다.
          </p>
        </div>
      </div>
    </div>
  );
};

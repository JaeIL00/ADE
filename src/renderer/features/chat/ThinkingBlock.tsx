import { memo } from "react";
import { Disclosure } from "../../components/ui/Disclosure.tsx";
import { ThinkingPulse } from "../../components/ui/ThinkingPulse.tsx";
import { useNow } from "../../lib/use-now.mts";
import { Icon } from "../../theme/icons.tsx";
import { thinkingLabel } from "./thinking-label.mts";

type ThinkingBlockProps = {
  readonly text: string;
  readonly streaming: boolean;
  readonly tokens: number;
  // 첫·마지막 조각을 받은 시각 (불러온 기록엔 없음)
  readonly startedAt?: number | undefined;
  readonly updatedAt?: number | undefined;
};

// 생각 중 경과 "생각 중… 3초": 1초마다 다시 그림 — 이 줄만 (끝난 블록마다 타이머를 두지 않게)
const StreamingLabel: React.FC<{ readonly startedAt: number | undefined }> = ({ startedAt }) => {
  const now = useNow(1000);
  return <>{thinkingLabel({ streaming: true, startedAt, now })}</>;
};

// thinking (목업 05-05): 기본 접힘, 생각 중엔 Thinking Pulse + 경과, 끝나면 "N초 동안 생각함", 본문은 펼쳤을 때만
export const ThinkingBlock = memo<ThinkingBlockProps>(({ text, streaming, tokens, startedAt, updatedAt }) => (
  <div data-component="ThinkingBlock" className="my-stack-xs">
    <Disclosure
      summary={
        <span className="flex items-center gap-1 text-callout text-fg-secondary">
          {/* 생각 중엔 Thinking Pulse (글자 전체를 깜빡이면 경과 초를 읽기 어려움) */}
          {streaming ? <ThinkingPulse /> : <Icon concept="thinking" size={12} />}
          <span className="numeric">
            {streaming ? (
              <StreamingLabel startedAt={startedAt} />
            ) : (
              thinkingLabel({ streaming: false, startedAt, updatedAt, now: 0 })
            )}
          </span>
          {tokens > 0 && <span className="text-caption text-fg-tertiary numeric">· 약 {tokens} 토큰</span>}
        </span>
      }
    >
      <p className="border-l border-separator pl-inset-card text-callout whitespace-pre-wrap text-fg-secondary">
        {text || "(요약 없음)"}
      </p>
    </Disclosure>
  </div>
));
ThinkingBlock.displayName = "ThinkingBlock";

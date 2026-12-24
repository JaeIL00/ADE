import { cn } from "../../lib/cn.mts";

// 점마다 어긋나게 깜빡임 (DS 8.3: 1.4s 주기로 순차)
const PULSE_DELAYS = ["0ms", "200ms", "400ms"] as const;

type ThinkingPulseProps = {
  // 접근성 이름이 있으면 상태로 읽힘, 없으면 장식 (옆 글자가 의미를 전달)
  readonly label?: string;
  readonly className?: string;
};

/**
 * Thinking Pulse (DS 8.3): Claude가 생각·작업 중임을 알리는 유일한 반복 애니메이션, 액센트 점 3개
 */
export const ThinkingPulse: React.FC<ThinkingPulseProps> = ({ label, className }) => (
  <span
    data-component="ThinkingPulse"
    {...(label ? { role: "status", "aria-label": label } : { "aria-hidden": true })}
    className={cn("flex shrink-0 items-center gap-px", className)}
  >
    {PULSE_DELAYS.map((delay) => (
      <span key={delay} className="size-2 animate-pulse rounded-full bg-accent" style={{ animationDelay: delay }} />
    ))}
  </span>
);

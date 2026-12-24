import type { UsageLevel } from "#shared/domain/usage.mts";
import { cn } from "../../lib/cn.mts";

const FILL: Readonly<Record<UsageLevel, string>> = {
  normal: "bg-fg-secondary",
  warning: "bg-warning",
  danger: "bg-danger",
  unknown: "bg-fg-tertiary",
};

/**
 * 사용률 막대 (DS 11.14): 48×4px, 트랙 separator, 채움 색은 단계별
 * className: 폭 바꾸기 (카드 안 진행 막대는 카드 폭 — 48px이면 꽉 차도 밑줄처럼 보임)
 */
export const Meter: React.FC<{
  readonly percent: number;
  readonly level: UsageLevel;
  readonly label: string;
  readonly className?: string;
  // 경고 기준 눈금 (목업 11-02: 막대 위 1px — 다음 경고까지 얼마나 남았는지 보이게)
  readonly ticks?: readonly number[];
}> = ({ percent, level, label, className, ticks = [] }) => (
  <span
    role="meter"
    aria-label={label}
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={percent}
    className={cn("relative block h-1 w-(--meter-w) shrink-0 overflow-hidden rounded-full bg-separator", className)}
  >
    <span
      className={cn("absolute inset-y-0 left-0 rounded-full", FILL[level])}
      style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
    />
    {ticks.map((tick) => (
      <span
        key={tick}
        data-meter-tick={tick}
        aria-hidden
        className="absolute inset-y-0 w-px bg-surface-raised"
        style={{ left: `${Math.min(100, Math.max(0, tick))}%` }}
      />
    ))}
  </span>
);

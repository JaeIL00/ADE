import { limitOf, overageLabel } from "#shared/domain/usage.mts";
import { useNow } from "../../lib/use-now.mts";
import { useChatStore } from "../../stores/chat.mts";
import { Icon } from "../../theme/icons.tsx";
import { useLimitState } from "./use-limit.mts";

/**
 * 한도 도달 배너 (M5-01, US-04, 목업 11-07): 입력창 위 — 어느 한도인지 · 재개 시각, 둘째 줄에 남은 시간과 "입력한 내용은 보관됩니다"
 * 재개 시각이 지나면 저절로 사라짐 (전송 막힘도 함께 풀림)
 */
export const LimitBanner: React.FC = () => {
  const limit = useLimitState();
  // 남은 시간 글은 분 단위라 30초마다
  const now = useNow(30_000);
  const info = useChatStore((state) => state.rateLimit?.info ?? null);
  const remaining = limit ? (limitOf(info, now)?.remaining ?? limit.remaining) : null;
  const overage = overageLabel(info);
  return limit ? (
    <div
      data-component="LimitBanner"
      role="alert"
      className="flex items-start gap-2 rounded-lg bg-danger-subtle px-inset-card py-2 text-callout text-fg"
    >
      <Icon concept="blocked" size={12} className="mt-1 shrink-0 text-danger" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span>
          {limit.window} 한도에 도달했습니다.{limit.reset ? ` ${limit.reset}에 다시 쓸 수 있습니다.` : ""}
        </span>
        {/* 쓰던 글은 그대로 두고 보내기만 막음 — 잃을까 봐 지우지 않게 */}
        <span className="text-caption text-fg-secondary numeric">
          {remaining ? `${remaining} · ` : ""}입력한 내용은 보관됩니다
        </span>
      </span>
      {overage && <span className="shrink-0 text-warning">{overage}</span>}
    </div>
  ) : null;
};

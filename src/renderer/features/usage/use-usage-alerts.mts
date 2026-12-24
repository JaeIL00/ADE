import { useEffect, useRef } from "react";
import type { RateLimitInfo } from "#shared/domain/agent.mts";
import { crossedThreshold, isLimited, percentOf, resetLabel, usageMessage } from "#shared/domain/usage.mts";
import { useChatStore } from "../../stores/chat.mts";

// threshold: 기준 넘음(토스트 + 비활성 시 시스템 알림), limit: 한도 도달(입력창 배너가 있어 시스템 알림만)
export type UsageNotice = { readonly kind: "threshold" | "limit"; readonly message: string };

type Seen = { readonly fiveHour: number | null; readonly sevenDay: number | null; readonly limited: boolean };

export const INITIAL_SEEN: Seen = { fiveHour: null, sevenDay: null, limited: false };

/**
 * 사용량 갱신 한 번에 새로 알릴 것
 * @returns 알림 목록과 다음 비교 기준
 */
export const usageNotices = (
  seen: Seen,
  info: RateLimitInfo | null,
  now: number,
  thresholds: readonly number[],
): { readonly notices: readonly UsageNotice[]; readonly seen: Seen } => {
  const fiveHour = percentOf(info?.fiveHour ?? null);
  const sevenDay = percentOf(info?.sevenDay ?? null);
  const limitedNow = isLimited(info);
  const limit = limitedNow && !seen.limited;
  const five = crossedThreshold(seen.fiveHour, fiveHour, thresholds);
  const seven = crossedThreshold(seen.sevenDay, sevenDay, thresholds);
  const reset = resetLabel(
    (info?.limitType === "seven_day" ? info.sevenDay?.resetsAt : info?.fiveHour?.resetsAt) ?? null,
    now,
  );
  // 같은 갱신에서 한도에 닿았으면 "95% 사용" 같은 기준 알림은 이미 지난 소식이라 생략
  const notices: readonly UsageNotice[] = limit
    ? [{ kind: "limit", message: `사용 한도에 도달했습니다.${reset ? ` ${reset}에 다시 쓸 수 있습니다.` : ""}` }]
    : [
        ...(five === null
          ? []
          : [
              {
                kind: "threshold" as const,
                message: usageMessage("5시간", five, resetLabel(info?.fiveHour?.resetsAt ?? null, now)),
              },
            ]),
        ...(seven === null
          ? []
          : [
              {
                kind: "threshold" as const,
                message: usageMessage("주간", seven, resetLabel(info?.sevenDay?.resetsAt ?? null, now)),
              },
            ]),
      ];
  return { notices, seen: { fiveHour, sevenDay, limited: limitedNow } };
};

/**
 * 사용량 기준을 새로 넘으면 한 번 알림 (M5-01, US-02), 한도 도달도 한 번 (US-04)
 * @param notify - 알림 하나를 표시
 */
// 사용량은 계정 전체 값: 작업 공간마다 같은 한도 소식을 받아도 알림은 창에 한 번 (기준 넘김 기록을 함께 씀)
const shared: { current: Seen } = { current: INITIAL_SEEN };

export const useUsageAlerts = (thresholds: readonly number[], notify: (notice: UsageNotice) => void): void => {
  const chatApi = useChatStore.useApi();
  const notifyRef = useRef(notify);
  useEffect(() => {
    notifyRef.current = notify;
  }, [notify]);
  useEffect(
    () =>
      chatApi.subscribe((state, before) => {
        const rateLimit = state.rateLimit;
        const changed = rateLimit !== before.rateLimit && rateLimit !== null;
        const result = changed ? usageNotices(shared.current, rateLimit.info, rateLimit.receivedAt, thresholds) : null;
        result?.notices.forEach((notice) => notifyRef.current(notice));
        result && (shared.current = result.seen);
      }),
    [thresholds, chatApi],
  );
};

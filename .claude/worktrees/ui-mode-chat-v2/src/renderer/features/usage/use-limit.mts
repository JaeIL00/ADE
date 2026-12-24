import { useEffect, useRef, useState } from "react";
import { type LimitState, isLimited, limitOf, limitResetAt } from "#shared/domain/usage.mts";
import { useChatStore } from "../../stores/chat.mts";

/**
 * 지금 한도 상태 (목업 11-07): 재개 시각에 한 번 다시 그려 배너·전송 막힘이 저절로 풀림 (매초 다시 그리지 않음)
 * @returns 한도 상태 또는 null
 */
export const useLimitState = (): LimitState | null => {
  const info = useChatStore((state) => state.rateLimit?.info ?? null);
  const [now, setNow] = useState(() => Date.now());
  const resetsAt = limitResetAt(info);
  useEffect(() => {
    const wait = resetsAt === null ? 0 : resetsAt * 1000 - Date.now();
    const timer = wait > 0 ? setTimeout(() => setNow(Date.now()), wait + 50) : undefined;
    return () => clearTimeout(timer);
  }, [resetsAt]);
  // 새 소식이 오면 그 수신 시각 기준 (마운트 시각이 오래돼도 남은 시간이 맞게)
  const receivedAt = useChatStore((state) => state.rateLimit?.receivedAt ?? 0);
  return limitOf(info, Math.max(now, receivedAt));
};

/**
 * 재개 시각이 지나 한도가 풀리면 한 번 알림 (목업 11-07): 그 시각에 타이머 하나 — 그 전에 새 사용량 소식이 오면 취소
 * @param onRelease - 풀린 한도 종류를 받아 알림
 */
export const useLimitRelease = (onRelease: (window: LimitState["window"]) => void): void => {
  const info = useChatStore((state) => state.rateLimit?.info ?? null);
  const limited = isLimited(info);
  const resetsAt = limitResetAt(info);
  const window = info?.limitType === "seven_day" ? "주간" : "5시간";
  const onReleaseRef = useRef(onRelease);
  useEffect(() => {
    onReleaseRef.current = onRelease;
  }, [onRelease]);
  useEffect(() => {
    const wait = limited && resetsAt !== null ? resetsAt * 1000 - Date.now() : 0;
    const timer = wait > 0 ? setTimeout(() => onReleaseRef.current(window), wait + 50) : undefined;
    return () => clearTimeout(timer);
  }, [limited, resetsAt, window]);
};

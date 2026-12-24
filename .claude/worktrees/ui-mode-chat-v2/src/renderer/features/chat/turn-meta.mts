import type { TurnUsage } from "#shared/domain/agent.mts";
import { formatCost, formatTokens } from "#shared/domain/usage.mts";

// 걸린 시간 (DS 13.3 계열): 1분 미만 "12.4초", 그 위 "2분 5초"
export const durationText = (ms: number): string => {
  const seconds = ms / 1000;
  const minutes = Math.floor(seconds / 60);
  return minutes > 0
    ? `${minutes}분${Math.round(seconds % 60) > 0 ? ` ${Math.round(seconds % 60)}초` : ""}`
    : `${seconds.toFixed(seconds < 10 ? 1 : 0).replace(/\.0$/, "")}초`;
};

/**
 * 턴 메타 줄 조각 (목업 05-12): 걸린 시간 · 입력/출력 토큰 · 비용(API 키일 때만 — 구독 로그인에서는 실제 청구가 아님), 모르는 값은 뺌
 * 입력은 캐시로 읽은 것까지 (턴이 실제로 처리한 맥락)
 */
export const turnMetaParts = (
  end: { readonly usage: TurnUsage; readonly durationMs: number | null; readonly costUsd: number },
  // 비용이 실제 청구일 때만 (API 키 로그인)
  showCost = false,
): readonly string[] => {
  const input = end.usage.inputTokens + end.usage.cacheReadTokens + end.usage.cacheCreationTokens;
  return [
    ...(end.durationMs !== null && end.durationMs > 0 ? [durationText(end.durationMs)] : []),
    ...(input > 0 || end.usage.outputTokens > 0
      ? [`입력 ${formatTokens(input)} · 출력 ${formatTokens(end.usage.outputTokens)} 토큰`]
      : []),
    ...(showCost && end.costUsd > 0 ? [formatCost(end.costUsd)] : []),
  ];
};

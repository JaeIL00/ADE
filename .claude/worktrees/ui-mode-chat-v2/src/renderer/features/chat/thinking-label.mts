import { formatDuration } from "#shared/domain/jobs.mts";

type ThinkingTiming = {
  readonly streaming: boolean;
  // 첫·마지막 조각을 받은 시각 (불러온 기록엔 없음)
  readonly startedAt?: number | undefined;
  readonly updatedAt?: number | undefined;
  readonly now: number;
};

/**
 * thinking 줄 라벨 (목업 05-05): 생각 중이면 경과 "생각 중… 3초", 끝나면 "6초 동안 생각함"(1분 넘으면 "1분 12초"),
 * 1초 안에 끝났으면 "잠깐 생각함", 시각이 없으면(불러온 기록) "생각"
 */
export const thinkingLabel = ({ streaming, startedAt, updatedAt, now }: ThinkingTiming): string =>
  streaming
    ? startedAt === undefined
      ? "생각 중…"
      : `생각 중… ${formatDuration(now - startedAt)}`
    : startedAt === undefined || updatedAt === undefined
      ? "생각"
      : updatedAt - startedAt < 1000
        ? "잠깐 생각함"
        : `${formatDuration(updatedAt - startedAt)} 동안 생각함`;

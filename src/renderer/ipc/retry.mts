import type { Result } from "#shared/result.mts";

// 기본 대기 함수
export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 실패하면 지연 목록 순서대로 기다렸다가 다시 시도
 * @param attempt - 시도 함수
 * @param delays - 재시도 전 대기(ms) 목록. 길이 = 최대 재시도 횟수
 * @param wait - 대기 함수 (테스트 주입용)
 * @returns 첫 성공 또는 마지막 실패
 */
export const retryWithBackoff = <T, E>(
  attempt: () => Promise<Result<T, E>>,
  delays: readonly number[],
  wait: (ms: number) => Promise<void> = sleep,
): Promise<Result<T, E>> =>
  delays.reduce<Promise<Result<T, E>>>(
    (previous, delay) => previous.then((result) => (result.ok ? result : wait(delay).then(attempt))),
    attempt(),
  );

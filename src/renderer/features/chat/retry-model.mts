import type { ChatRetry } from "../../stores/chat.mts";

// 연결 오류(HTTP 응답 없음)인지
const noResponse = (retry: Pick<ChatRetry, "status">): boolean => retry.status === null;

/**
 * 재시도 안내 제목 (목업 05-08): 무엇 때문에 · 몇 번째/최대 (남은 초는 화면에서 셈)
 */
export const retryTitle = (retry: Pick<ChatRetry, "attempt" | "maxRetries" | "status" | "cause">): string => {
  const why =
    retry.cause === "overloaded"
      ? "API 과부하로"
      : retry.cause === "rate_limit"
        ? "요청 한도로"
        : noResponse(retry)
          ? "연결 문제로"
          : "API 오류로";
  const count = retry.maxRetries > 0 ? ` (${retry.attempt}/${retry.maxRetries})` : ` (${retry.attempt}회째)`;
  return `${why} 재시도 중${count}`;
};

// 원인 한 문장 (사과 없이, 사용자가 할 일이 없으면 자동으로 다시 시도한다는 사실)
export const retryCause = (retry: Pick<ChatRetry, "status" | "cause">): string => {
  const code = retry.status === null ? "" : ` (${retry.status})`;
  return retry.cause === "overloaded"
    ? `Anthropic API가 과부하 상태입니다${code}. 자동으로 다시 시도합니다.`
    : retry.cause === "rate_limit"
      ? `요청 한도에 걸렸습니다${code}. 잠시 뒤 자동으로 다시 시도합니다.`
      : noResponse(retry)
        ? "API에 연결하지 못했습니다. 네트워크를 확인하는 동안 자동으로 다시 시도합니다."
        : `Anthropic API가 오류를 반환했습니다${code}. 자동으로 다시 시도합니다.`;
};

// 남은 초 (0 아래로 내려가지 않음): 재시도 알림을 받은 시각 기준
export const retryRemainingSeconds = (delayMs: number, receivedAt: number, now: number): number =>
  Math.max(0, Math.ceil((delayMs - (now - receivedAt)) / 1000));

// 재시도 뒤 연결됨 (목업 05-08b): 몇 번 · 얼마나 기다렸는지
export const recoveredText = (recovered: { readonly attempts: number; readonly waitedMs: number }): string =>
  `재시도 ${recovered.attempts}회 후 연결됨 · ${Math.round(recovered.waitedMs / 1000)}초 지연`;

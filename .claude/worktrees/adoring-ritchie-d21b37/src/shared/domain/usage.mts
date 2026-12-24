import type { RateLimitInfo, RateLimitWindow, TurnContext, TurnUsage } from "./agent.mts";
import { dateText, relativeTimeText } from "./time-text.mts";

// 사용량 단계 (DS 11.14): 기준 전 normal, 첫 기준 이상 warning, 둘째 기준 이상 danger, 값 없음 unknown
export type UsageLevel = "normal" | "warning" | "danger" | "unknown";

export const DEFAULT_THRESHOLDS: readonly number[] = [80, 95];

// 0~1 비율 → % (값 없으면 null)
export const percentOf = (window: RateLimitWindow | null): number | null =>
  window?.utilization === null || window?.utilization === undefined ? null : Math.round(window.utilization * 100);

/**
 * 사용률 단계 (US-02)
 * @param thresholds - 설정 기준 (오름차순이 아니어도 됨)
 */
export const levelOf = (percent: number | null, thresholds: readonly number[] = DEFAULT_THRESHOLDS): UsageLevel => {
  const [warn = 80, danger = 95] = [...thresholds].sort((a, b) => a - b);
  return percent === null ? "unknown" : percent >= danger ? "danger" : percent >= warn ? "warning" : "normal";
};

// 한도 도달 (US-04): status rejected
export const isLimited = (info: RateLimitInfo | null): boolean => info?.status === "rejected";

// overage 사용 가능·사용 중 (US-04)
export const overageLabel = (info: RateLimitInfo | null): string | null =>
  info?.usingOverage
    ? "초과 사용 중"
    : info?.overageStatus === "allowed" || info?.overageStatus === "allowed_warning"
      ? "초과 사용 가능"
      : null;

const pad = (value: number): string => String(value).padStart(2, "0");

/**
 * 초기화 시각 (resetsAt은 초 단위) → "14:30", 내일이면 "내일 14:30", 그 뒤면 "9/30 14:30"
 */
export const resetLabel = (resetsAtSec: number | null, now: number): string | null => {
  const at = resetsAtSec === null ? null : new Date(resetsAtSec * 1000);
  const today = new Date(now);
  const dayDiff =
    at === null
      ? 0
      : Math.round(
          (new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime() -
            new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) /
            86_400_000,
        );
  const time = at ? `${pad(at.getHours())}:${pad(at.getMinutes())}` : "";
  return at === null
    ? null
    : dayDiff <= 0
      ? time
      : dayDiff === 1
        ? `내일 ${time}`
        : // 날짜는 앱 공통 표기 (DS 13.3 "9월 21일", 다른 해면 연도) — 예전엔 "3/18"처럼 미국식 빗금
          // 요일도 (목업 11-02 "날짜 + 요일 + 시각": 주간 한도는 "목요일 오전"처럼 요일로 기억함)
          `${dateText(at.getTime(), now)} (${WEEKDAYS[at.getDay()] ?? ""}) ${time}`;
};

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;

// 이보다 오래된 수신은 시각 대신 "2시간 전" (목업 11-03: 낡은 값이 낡은 줄 보이게)
const STALE_RECEIPT_MS = 30 * 60_000;

/**
 * 사용량을 마지막으로 받은 때: 30분 안이면 "13:02", 그보다 오래면 "45분 전"·"2시간 전", 하루 넘으면 "어제"·날짜
 */
export const receivedLabel = (at: number, now: number): string => {
  const elapsed = now - at;
  const hours = Math.floor(elapsed / 3_600_000);
  return elapsed <= STALE_RECEIPT_MS
    ? `${pad(new Date(at).getHours())}:${pad(new Date(at).getMinutes())}`
    : elapsed < 3_600_000
      ? `${Math.floor(elapsed / 60_000)}분 전`
      : hours < 24
        ? `${hours}시간 전`
        : relativeTimeText(at, now);
};

/**
 * 새로 넘은 기준 (알림은 기준마다 한 번, US-02)
 * @returns 이전 값보다 커지며 넘은 가장 높은 기준, 없으면 null
 */
export const crossedThreshold = (
  previous: number | null,
  next: number | null,
  thresholds: readonly number[] = DEFAULT_THRESHOLDS,
): number | null =>
  next === null
    ? null
    : ([...thresholds]
        .sort((a, b) => b - a)
        .find((threshold) => next >= threshold && (previous === null || previous < threshold)) ?? null);

// 경고 문구 (DS 13장 문구 규칙: 사실 + 다음 시각)
export const usageMessage = (windowName: string, threshold: number, reset: string | null): string =>
  `${windowName} 한도의 ${threshold}%를 사용했습니다.${reset ? ` ${reset}에 초기화됩니다.` : ""}`;

// 대화 누적 (US-03): 토큰·비용 합계, 컨텍스트는 마지막으로 알려진 값
export type SessionTotals = TurnUsage & { readonly costUsd: number; readonly context: TurnContext | null };

type TurnEndLike = { readonly usage: TurnUsage; readonly costUsd: number; readonly context: TurnContext | null };

export const sessionTotals = (ends: readonly TurnEndLike[]): SessionTotals =>
  ends.reduce<SessionTotals>(
    (sum, end) => ({
      inputTokens: sum.inputTokens + end.usage.inputTokens,
      outputTokens: sum.outputTokens + end.usage.outputTokens,
      cacheReadTokens: sum.cacheReadTokens + end.usage.cacheReadTokens,
      cacheCreationTokens: sum.cacheCreationTokens + end.usage.cacheCreationTokens,
      costUsd: sum.costUsd + end.costUsd,
      context: end.context ?? sum.context,
    }),
    { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0, costUsd: 0, context: null },
  );

// 컨텍스트 사용률 %와 단계 (DS 11.11: 70% warning, 90% danger + /compact 제안)
export const contextPercent = (context: TurnContext | null): number | null =>
  context ? Math.min(100, Math.round((context.usedTokens / context.windowTokens) * 100)) : null;

export const contextLevelOf = (percent: number | null): UsageLevel => levelOf(percent, [70, 90]);

/**
 * 입력창 위 컨텍스트 안내 수준 (목업 05-13): 70% 이상 warning(이 대화에서 닫을 수 있음), 90% 이상 danger(닫을 수 없음)
 * @param dismissed - 이 대화에서 "다시 보지 않기"를 눌렀는지
 */
export const contextNoticeLevel = (percent: number | null, dismissed: boolean): "warning" | "danger" | null => {
  const level = contextLevelOf(percent);
  return level === "danger" ? "danger" : level === "warning" && !dismissed ? "warning" : null;
};

// 비용 표시 "$0.42" (1센트 미만은 "<$0.01")
export const formatCost = (usd: number): string => (usd > 0 && usd < 0.01 ? "<$0.01" : `$${usd.toFixed(2)}`);

// 토큰 수 (DS 13.3: 999 · 12.3k · 150k · 1.2M) — 앱 전체가 이 하나를 씀 (예전엔 대시보드 "12K", 1M 창은 "1000k")
export const formatTokens = (count: number): string =>
  // "12.0k"처럼 의미 없는 소수점은 빼기
  count >= 1_000_000
    ? `${(count / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`
    : count >= 1000
      ? `${(count / 1000).toFixed(count >= 100_000 ? 0 : 1).replace(/\.0$/, "")}k`
      : String(count);

// 컨텍스트 구성 (SDK getContextUsage, /context와 같은 분류). kind: used 사용 · free 남음 · buffer 압축 예비 · deferred 창 밖
export type ContextCategory = {
  readonly name: string;
  readonly tokens: number;
  readonly kind: "used" | "free" | "buffer" | "deferred";
};

export type ContextBreakdown = {
  readonly model: string;
  readonly totalTokens: number;
  readonly maxTokens: number;
  readonly percentage: number;
  readonly categories: readonly ContextCategory[];
};

// SDK 분류 이름 → 화면 이름 (DS 13.1: 원문 유지 용어 목록에 없어 한국어로). 모르는 이름은 원문 그대로
const CONTEXT_LABELS: Readonly<Record<string, string>> = {
  "System prompt": "시스템 프롬프트",
  "System tools": "시스템 도구",
  "MCP tools": "MCP 도구",
  "Custom agents": "사용자 에이전트",
  "Memory files": "메모리 파일",
  Skills: "스킬",
  Messages: "메시지",
  "Autocompact buffer": "자동 압축 예비",
  "Free space": "남은 공간",
};

export const contextCategoryLabel = (name: string): string => CONTEXT_LABELS[name] ?? name;

// 창 안 항목만 (deferred는 창 밖이라 비율 계산에서 뺌), 비율은 창 크기 기준
export const contextShares = (breakdown: ContextBreakdown): readonly (ContextCategory & { readonly share: number })[] =>
  breakdown.categories
    .filter((category) => category.kind !== "deferred" && category.tokens > 0)
    .map((category) => ({
      ...category,
      share: breakdown.maxTokens > 0 ? (category.tokens / breakdown.maxTokens) * 100 : 0,
    }));

/**
 * 모델 전환 제안을 띄울 5시간 사용률 (목업 11-06): 위험 기준(마지막 기준, 기본 95%) 이상이고 아직 한도 전일 때
 * @returns 사용률 또는 null
 */
export const switchSuggestionPercent = (info: RateLimitInfo | null, thresholds: readonly number[]): number | null => {
  const percent = percentOf(info?.fiveHour ?? null);
  return levelOf(percent, thresholds) === "danger" && !isLimited(info) ? percent : null;
};

// 한도 도달 상태 (목업 11-07): 어느 한도인지 · 재개 시각 · 남은 시간
export type LimitState = {
  readonly window: "5시간" | "주간";
  readonly reset: string | null;
  readonly remaining: string | null;
};

// 걸린 한도의 초기화 시각 (초)
export const limitResetAt = (info: RateLimitInfo | null): number | null =>
  (info?.limitType === "seven_day" ? info.sevenDay?.resetsAt : info?.fiveHour?.resetsAt) ?? null;

// 남은 시간 "1시간 25분 남음" · "2일 3시간 남음" · "5분 남음" (1분 미만도 1분)
export const remainingText = (resetsAtSec: number, now: number): string => {
  const minutes = Math.max(1, Math.ceil((resetsAtSec * 1000 - now) / 60_000));
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  return days > 0
    ? `${days}일${hours % 24 > 0 ? ` ${hours % 24}시간` : ""} 남음`
    : hours > 0
      ? `${hours}시간${minutes % 60 > 0 ? ` ${minutes % 60}분` : ""} 남음`
      : `${minutes}분 남음`;
};

/**
 * 지금 한도에 걸려 있는지 (목업 11-07): 거부 상태라도 재개 시각이 지났으면 풀린 것으로 — 다음 사용량 소식이 올 때까지 막혀 있지 않게
 * @returns 한도 상태 또는 null
 */
export const limitOf = (info: RateLimitInfo | null, now: number): LimitState | null => {
  const resetsAt = limitResetAt(info);
  return isLimited(info) && (resetsAt === null || resetsAt * 1000 > now)
    ? {
        window: info?.limitType === "seven_day" ? "주간" : "5시간",
        reset: resetLabel(resetsAt, now),
        remaining: resetsAt === null ? null : remainingText(resetsAt, now),
      }
    : null;
};

// 재개 알림 문구 (목업 11-07 "5시간 한도가 초기화되었습니다")
export const limitReleasedMessage = (window: LimitState["window"]): string =>
  `${window} 한도가 초기화되었습니다. 다시 보낼 수 있습니다.`;

/**
 * 사용량 알림을 어디로 보낼지 (목업 12-06 알림 방식): 자동 = 토스트 + 비활성이면 시스템 알림, 앱 안만 = 토스트, 끄기 = 없음
 * 한도 도달 배너는 알림이 아니라 상태라 이 설정과 상관없이 보임
 */
export const usageNoticeChannels = (
  notify: "auto" | "inApp" | "off",
): { readonly toast: boolean; readonly system: boolean } => ({ toast: notify !== "off", system: notify === "auto" });

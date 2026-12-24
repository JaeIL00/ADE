import { describe, expect, it } from "vitest";
import type { RateLimitInfo } from "./agent.mts";
import {
  contextCategoryLabel,
  contextLevelOf,
  contextNoticeLevel,
  switchSuggestionPercent,
  limitOf,
  limitReleasedMessage,
  usageNoticeChannels,
  contextPercent,
  formatCost,
  formatTokens,
  sessionTotals,
  crossedThreshold,
  isLimited,
  levelOf,
  overageLabel,
  percentOf,
  resetLabel,
  receivedLabel,
  usageMessage,
} from "./usage.mts";

const info = (patch: Partial<RateLimitInfo>): RateLimitInfo => ({
  status: "allowed",
  limitType: "five_hour",
  fiveHour: { utilization: 0.42, resetsAt: null },
  sevenDay: null,
  overageStatus: null,
  usingOverage: false,
  ...patch,
});

describe("사용량 판정", () => {
  it("비율 → %, 값 없음은 null", () => {
    expect(percentOf({ utilization: 0.425, resetsAt: null })).toBe(43);
    expect(percentOf({ utilization: null, resetsAt: null })).toBeNull();
    expect(percentOf(null)).toBeNull();
  });

  it("단계 경계: 79 normal, 80 warning, 95 danger, 값 없음 unknown, 사용자 기준", () => {
    expect([79, 80, 94, 95].map((p) => levelOf(p))).toEqual(["normal", "warning", "warning", "danger"]);
    expect(levelOf(null)).toBe("unknown");
    expect(levelOf(60, [90, 50])).toBe("warning");
  });

  it("한도 도달·초과 사용", () => {
    expect(isLimited(info({ status: "rejected" }))).toBe(true);
    expect(isLimited(info({}))).toBe(false);
    expect(overageLabel(info({ usingOverage: true }))).toBe("초과 사용 중");
    expect(overageLabel(info({ overageStatus: "allowed" }))).toBe("초과 사용 가능");
    expect(overageLabel(info({ overageStatus: "rejected" }))).toBeNull();
  });

  it("넘은 기준은 한 번만, 가장 높은 것", () => {
    expect(crossedThreshold(null, 82)).toBe(80);
    expect(crossedThreshold(82, 85)).toBeNull();
    expect(crossedThreshold(70, 96)).toBe(95);
    expect(crossedThreshold(90, null)).toBeNull();
  });
});

describe("초기화 시각·문구", () => {
  const now = new Date(2026, 8, 29, 10, 0).getTime();
  const sec = (d: Date) => d.getTime() / 1000;
  it("오늘·내일·그 뒤", () => {
    expect(resetLabel(sec(new Date(2026, 8, 29, 14, 30)), now)).toBe("14:30");
    expect(resetLabel(sec(new Date(2026, 8, 30, 9, 5)), now)).toBe("내일 09:05");
    expect(resetLabel(sec(new Date(2026, 9, 3, 18, 0)), now)).toBe("10월 3일 (토) 18:00");
    expect(resetLabel(sec(new Date(2027, 2, 18, 2, 46)), now)).toBe("2027년 3월 18일 (목) 02:46");
    expect(resetLabel(null, now)).toBeNull();
  });
  it("경고 문구", () => {
    expect(usageMessage("5시간", 80, "14:30")).toBe("5시간 한도의 80%를 사용했습니다. 14:30에 초기화됩니다.");
  });
});

describe("대화 누적 (M5-02)", () => {
  const usage = (input: number, output: number) => ({
    inputTokens: input,
    outputTokens: output,
    cacheReadTokens: 1,
    cacheCreationTokens: 0,
  });
  it("토큰·비용 합계, 컨텍스트는 마지막 값, 사용률 단계", () => {
    const totals = sessionTotals([
      { usage: usage(10, 5), costUsd: 0.01, context: { usedTokens: 1000, windowTokens: 200_000 } },
      { usage: usage(20, 5), costUsd: 0.02, context: null },
    ]);
    expect(totals).toMatchObject({
      inputTokens: 30,
      outputTokens: 10,
      cacheReadTokens: 2,
      context: { usedTokens: 1000 },
    });
    expect(totals.costUsd).toBeCloseTo(0.03);
    expect(contextPercent({ usedTokens: 150_000, windowTokens: 200_000 })).toBe(75);
    expect([69, 70, 90].map(contextLevelOf)).toEqual(["normal", "warning", "danger"]);
    expect([
      formatCost(0.004),
      formatCost(0.426),
      formatTokens(999),
      formatTokens(12_345),
      formatTokens(150_000),
      formatTokens(1_000_000),
      formatTokens(1_250_000),
    ]).toEqual(["<$0.01", "$0.43", "999", "12.3k", "150k", "1M", "1.3M"]);
  });
});

describe("contextCategoryLabel", () => {
  it("알려진 SDK 분류는 한국어", () => {
    expect(contextCategoryLabel("Messages")).toBe("메시지");
    expect(contextCategoryLabel("Free space")).toBe("남은 공간");
    expect(contextCategoryLabel("Autocompact buffer")).toBe("자동 압축 예비");
  });

  it("모르는 분류는 원문 그대로", () => {
    expect(contextCategoryLabel("Plugin hooks")).toBe("Plugin hooks");
  });
});

describe("contextNoticeLevel (목업 05-13)", () => {
  it("70%부터 warning(닫으면 숨김), 90%부터 danger(닫아도 보임)", () => {
    expect(contextNoticeLevel(69, false)).toBeNull();
    expect(contextNoticeLevel(78, false)).toBe("warning");
    expect(contextNoticeLevel(78, true)).toBeNull();
    expect(contextNoticeLevel(92, true)).toBe("danger");
    expect(contextNoticeLevel(null, false)).toBeNull();
  });
});

describe("switchSuggestionPercent (목업 11-06)", () => {
  const info = (utilization: number, status = "allowed"): RateLimitInfo =>
    ({
      status,
      limitType: "five_hour",
      fiveHour: { utilization, resetsAt: null },
      sevenDay: null,
    }) as RateLimitInfo;

  it("5시간 사용률이 위험 기준 이상이고 한도 전일 때만", () => {
    expect(switchSuggestionPercent(info(0.96), [80, 95])).toBe(96);
    expect(switchSuggestionPercent(info(0.86), [80, 95])).toBeNull();
    expect(switchSuggestionPercent(info(0.86), [70, 85])).toBe(86);
    expect(switchSuggestionPercent(info(1, "rejected"), [80, 95])).toBeNull();
    expect(switchSuggestionPercent(null, [80, 95])).toBeNull();
  });
});

describe("limitOf (목업 11-07)", () => {
  const NOW = new Date(2026, 9, 19, 13, 5).getTime();
  const at = (minutes: number): number => Math.floor((NOW + minutes * 60_000) / 1000);
  const limited = (resetsAt: number, limitType = "five_hour"): RateLimitInfo =>
    ({
      status: "rejected",
      limitType,
      fiveHour: { utilization: 1, resetsAt },
      sevenDay: { utilization: 1, resetsAt },
    }) as RateLimitInfo;

  it("어느 한도인지 · 재개 시각 · 남은 시간", () => {
    expect(limitOf(limited(at(85)), NOW)).toEqual({ window: "5시간", reset: "14:30", remaining: "1시간 25분 남음" });
    expect(limitOf(limited(at(5)), NOW)?.remaining).toBe("5분 남음");
    expect(limitOf(limited(at(60 * 51), "seven_day"), NOW)).toMatchObject({
      window: "주간",
      remaining: "2일 3시간 남음",
    });
  });

  it("재개 시각이 지났으면 풀림, 거부가 아니면 없음", () => {
    expect(limitOf(limited(at(-1)), NOW)).toBeNull();
    expect(limitOf({ ...limited(at(30)), status: "allowed" }, NOW)).toBeNull();
  });
});

describe("limitReleasedMessage", () => {
  it("어느 한도가 풀렸는지 + 다음 행동", () => {
    expect(limitReleasedMessage("주간")).toBe("주간 한도가 초기화되었습니다. 다시 보낼 수 있습니다.");
  });
});

describe("usageNoticeChannels (목업 12-06)", () => {
  it("자동 · 앱 안만 · 끄기", () => {
    expect(usageNoticeChannels("auto")).toEqual({ toast: true, system: true });
    expect(usageNoticeChannels("inApp")).toEqual({ toast: true, system: false });
    expect(usageNoticeChannels("off")).toEqual({ toast: false, system: false });
  });
});

describe("receivedLabel (목업 11-03)", () => {
  const now = new Date(2026, 9, 20, 15, 0).getTime();
  it("30분 안이면 시각, 오래되면 상대 시각", () => {
    expect(receivedLabel(now - 10 * 60_000, now)).toBe("14:50");
    expect(receivedLabel(now - 2 * 3_600_000, now)).toBe("2시간 전");
    expect(receivedLabel(now - 30 * 3_600_000, now)).toBe("어제");
    expect(receivedLabel(now - 31 * 60_000, now)).toBe("31분 전");
  });
});

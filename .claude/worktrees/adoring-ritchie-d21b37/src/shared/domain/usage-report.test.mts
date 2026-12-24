import { describe, expect, it } from "vitest";
import {
  type UsageEntry,
  aggregateUsage,
  axisMax,
  cacheReadRatio,
  familyOf,
  formatTokens,
  usageEntryOf,
} from "./usage-report.mts";

// 2026-10-19 12:00 (로컬)
const NOW = new Date(2026, 9, 19, 12).getTime();
const at = (daysAgo: number, hour = 10): number => new Date(2026, 9, 19 - daysAgo, hour).getTime();
const entry = (patch: Partial<UsageEntry>): UsageEntry => ({
  messageId: "m",
  sessionId: "s1",
  cwd: "/Users/me/app",
  model: "claude-opus-5-5",
  at: at(0),
  input: 100,
  output: 50,
  cacheRead: 0,
  cacheWrite: 0,
  ...patch,
});

describe("aggregateUsage (US-05)", () => {
  it("기간의 날마다 모델별 토큰(입력+출력), 같은 응답은 한 번만, 기간 밖은 직전 기간으로", () => {
    const report = aggregateUsage(
      [
        entry({ messageId: "a", at: at(0), input: 10, output: 5 }),
        // 같은 응답의 다음 줄 (최종값)
        entry({ messageId: "a", at: at(0), input: 10, output: 90 }),
        entry({ messageId: "b", at: at(2), model: "claude-sonnet-5-5", sessionId: "s2", cwd: "/w/api" }),
        entry({ messageId: "c", at: at(9), input: 1000, output: 0 }),
      ],
      { days: 7, now: NOW },
    );
    expect(report.days).toHaveLength(7);
    expect(report.days.at(-1)).toMatchObject({ date: "2026-10-19", total: 100, byModel: { Opus: 100 } });
    expect(report.days.at(-3)).toMatchObject({ date: "2026-10-17", byModel: { Sonnet: 150 } });
    expect(report.totals).toMatchObject({ tokens: 250, sessions: 2, responses: 2 });
    expect(report.previousTokens).toBe(1000);
    expect(report.models).toEqual([
      { family: "Opus", tokens: 100 },
      { family: "Sonnet", tokens: 150 },
    ]);
    expect(report.projects.map((project) => [project.name, project.tokens, project.sessions])).toEqual([
      ["api", 150, 1],
      ["app", 100, 1],
    ]);
  });

  it("프로젝트 필터: 요약·막대·모델별·직전 기간은 그 프로젝트만, 프로젝트별 표는 전부", () => {
    const report = aggregateUsage(
      [
        entry({ messageId: "a", at: at(0), input: 100, output: 0 }),
        entry({
          messageId: "b",
          at: at(1),
          model: "claude-sonnet-5-5",
          sessionId: "s2",
          cwd: "/w/api",
          input: 40,
          output: 0,
        }),
        entry({ messageId: "c", at: at(9), cwd: "/w/api", input: 7, output: 0 }),
      ],
      { days: 7, now: NOW, cwd: "/w/api" },
    );
    expect(report.totals).toMatchObject({ tokens: 40, sessions: 1, responses: 1 });
    expect(report.models).toEqual([{ family: "Sonnet", tokens: 40 }]);
    expect(report.days.reduce((total, day) => total + day.total, 0)).toBe(40);
    expect(report.previousTokens).toBe(7);
    expect(report.projects.map((project) => project.name)).toEqual(["app", "api"]);
  });

  it("데이터가 없으면 0으로 채운 날들", () => {
    const report = aggregateUsage([], { days: 30, now: NOW });
    expect(report.days).toHaveLength(30);
    expect(report.totals.tokens).toBe(0);
    expect(cacheReadRatio(report.totals)).toBeNull();
  });
});

describe("usageEntryOf", () => {
  const line = (patch: Record<string, unknown>) =>
    JSON.stringify({
      type: "assistant",
      sessionId: "s1",
      cwd: "/p",
      timestamp: "2026-10-19T01:00:00.000Z",
      message: {
        id: "msg_1",
        model: "claude-haiku-4-5",
        usage: { input_tokens: 3, output_tokens: 7, cache_read_input_tokens: 90, cache_creation_input_tokens: 10 },
      },
      ...patch,
    });
  it("assistant 줄의 사용량, 사용자·합성 응답·깨진 줄은 null", () => {
    expect(usageEntryOf(line({}))).toMatchObject({
      messageId: "msg_1",
      model: "claude-haiku-4-5",
      input: 3,
      output: 7,
      cacheRead: 90,
      cacheWrite: 10,
    });
    expect(usageEntryOf(line({ type: "user" }))).toBeNull();
    expect(usageEntryOf(line({ message: { id: "x", model: "<synthetic>", usage: {} } }))).toBeNull();
    expect(usageEntryOf("{not json")).toBeNull();
  });
});

describe("표시 도우미", () => {
  it("모델 계열·토큰 표기·축 상한·캐시 비율", () => {
    expect([
      familyOf("claude-opus-5-5"),
      familyOf("claude-sonnet-5"),
      familyOf("claude-haiku-4-5"),
      familyOf("x"),
    ]).toEqual(["Opus", "Sonnet", "Haiku", "기타"]);
    expect([formatTokens(1_234_567), formatTokens(12_400_000), formatTokens(340_200), formatTokens(12)]).toEqual([
      "1.2M",
      "12.4M",
      "340k",
      "12",
    ]);
    expect(axisMax(1_000_000, 400_000)).toBe(1_200_000);
    expect(axisMax(0, 400_000)).toBe(400_000);
    expect(
      cacheReadRatio({ tokens: 0, input: 10, output: 0, cacheRead: 80, cacheWrite: 10, sessions: 0, responses: 0 }),
    ).toBe(0.8);
  });
});

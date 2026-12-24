import { describe, expect, it } from "vitest";
import { durationText, turnMetaParts } from "./turn-meta.mts";

const usage = (input: number, output: number, cacheRead = 0) => ({
  inputTokens: input,
  outputTokens: output,
  cacheReadTokens: cacheRead,
  cacheCreationTokens: 0,
});

describe("durationText", () => {
  it("10초 미만은 소수 한 자리, 1분 미만은 초, 그 위는 분·초", () => {
    expect(durationText(4_200)).toBe("4.2초");
    expect(durationText(3_000)).toBe("3초");
    expect(durationText(12_400)).toBe("12초");
    expect(durationText(125_000)).toBe("2분 5초");
    expect(durationText(120_000)).toBe("2분");
  });
});

describe("turnMetaParts", () => {
  it("걸린 시간 · 입력(캐시 포함)/출력", () => {
    expect(turnMetaParts({ usage: usage(120, 1_100, 8_080), durationMs: 12_400, costUsd: 0.08 })).toEqual([
      "12초",
      "입력 8.2k · 출력 1.1k 토큰",
    ]);
  });

  it("API 키 로그인이면 이 턴 비용까지", () => {
    expect(turnMetaParts({ usage: usage(10, 5), durationMs: 1_000, costUsd: 0.08 }, true)).toEqual([
      "1초",
      "입력 10 · 출력 5 토큰",
      "$0.08",
    ]);
  });

  it("모르는 값은 뺌 (지난 대화 기록·중단)", () => {
    expect(turnMetaParts({ usage: usage(0, 0), durationMs: null, costUsd: 0 })).toEqual([]);
    expect(turnMetaParts({ usage: usage(10, 5), durationMs: null, costUsd: 0 })).toEqual(["입력 10 · 출력 5 토큰"]);
  });
});

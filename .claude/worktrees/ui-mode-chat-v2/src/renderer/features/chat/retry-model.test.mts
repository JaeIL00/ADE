import { describe, expect, it } from "vitest";
import { recoveredText, retryCause, retryRemainingSeconds, retryTitle } from "./retry-model.mts";

describe("재시도 안내 (목업 05-08)", () => {
  it("제목: 원인 · 몇 번째/최대 (최대를 모르면 회째)", () => {
    expect(retryTitle({ attempt: 2, maxRetries: 10, status: 529, cause: "overloaded" })).toBe(
      "API 과부하로 재시도 중 (2/10)",
    );
    expect(retryTitle({ attempt: 1, maxRetries: 10, status: null, cause: "unknown" })).toBe(
      "연결 문제로 재시도 중 (1/10)",
    );
    expect(retryTitle({ attempt: 3, maxRetries: 0, status: 500, cause: "server_error" })).toBe(
      "API 오류로 재시도 중 (3회째)",
    );
  });

  it("원인 한 문장: 과부하·한도·연결·그 밖", () => {
    expect(retryCause({ status: 529, cause: "overloaded" })).toBe(
      "Anthropic API가 과부하 상태입니다 (529). 자동으로 다시 시도합니다.",
    );
    expect(retryCause({ status: null, cause: "unknown" })).toMatch(/연결하지 못했습니다/);
    expect(retryCause({ status: 500, cause: "server_error" })).toBe(
      "Anthropic API가 오류를 반환했습니다 (500). 자동으로 다시 시도합니다.",
    );
  });

  it("남은 초는 받은 시각부터 줄고 0 아래로 내려가지 않음, 연결됨 문구", () => {
    expect([0, 2500, 9000].map((elapsed) => retryRemainingSeconds(8000, 1000, 1000 + elapsed))).toEqual([8, 6, 0]);
    expect(recoveredText({ attempts: 2, waitedMs: 14_200 })).toBe("재시도 2회 후 연결됨 · 14초 지연");
  });
});

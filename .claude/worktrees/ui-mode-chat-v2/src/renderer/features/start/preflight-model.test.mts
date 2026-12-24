import { describe, expect, it } from "vitest";
import type { CliInfo } from "#shared/domain/cli.mts";
import { composerBlockedText, preflightState, shouldRecheckOnFocus } from "./preflight-model.mts";

const info = (patch: Partial<CliInfo>): CliInfo => ({
  path: "/bin/claude",
  version: "2.1.278",
  compatible: true,
  source: "auto",
  loggedIn: true,
  subscriptionType: "max",
  ...patch,
});

describe("preflightState", () => {
  it.each([
    [null, "checking"],
    [info({ path: null, version: null, compatible: false }), "missing"],
    [info({ version: null, compatible: false }), "missing"],
    [info({ version: "2.0.1", compatible: false }), "incompatible"],
    [info({ loggedIn: false }), "loggedOut"],
    [info({ loggedIn: null }), "ok"],
    [info({}), "ok"],
  ] as const)("%o → %s", (input, expected) => {
    expect(preflightState(input)).toBe(expected);
  });
});

describe("입력창 안내", () => {
  it("막힌 이유와 할 일 — 기다리면 풀리는 상태만 '…중'", () => {
    expect(composerBlockedText(false, "ok")).toBe("Claude 연결 중…");
    expect(composerBlockedText(true, "checking")).toBe("Claude Code 확인 중…");
    expect(composerBlockedText(true, "loggedOut")).toBe("Claude Code에 로그인하면 대화할 수 있습니다");
    expect(composerBlockedText(true, "incompatible")).toBe("Claude Code를 업데이트하면 대화할 수 있습니다");
    expect(composerBlockedText(true, "missing")).toBe("Claude Code를 설치하면 대화할 수 있습니다");
  });
});

describe("shouldRecheckOnFocus (목업 01-05·06)", () => {
  it("터미널에서 고칠 수 있는 문제일 때만 돌아오면 다시 확인", () => {
    expect((["missing", "loggedOut", "incompatible", "checking", "ok"] as const).map(shouldRecheckOnFocus)).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
  });
});

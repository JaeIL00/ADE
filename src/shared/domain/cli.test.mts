import { describe, expect, it } from "vitest";
import { billingModeOf, classifyCliUpdate, parseCliVersion, searchedLabel, versionAtLeast } from "./cli.mts";

describe("parseCliVersion · versionAtLeast", () => {
  it("버전 문자열 추출", () => {
    expect(parseCliVersion("2.1.278 (Claude Code)\n")).toBe("2.1.278");
    expect(parseCliVersion("unknown")).toBeNull();
  });

  it.each([
    ["2.1.278", "2.1.200", true],
    ["2.1.200", "2.1.200", true],
    ["2.1.199", "2.1.200", false],
    ["3.0.0", "2.9.999", true],
    ["2.10.0", "2.9.0", true],
  ])("%s ≥ %s → %s", (a, b, expected) => {
    expect(versionAtLeast(a, b)).toBe(expected);
  });
});

describe("classifyCliUpdate", () => {
  it("버전이 올라가면 updated", () => {
    expect(classifyCliUpdate({ before: "2.1.285", after: "2.1.290", ok: true, output: "" })).toEqual({
      status: "updated",
    });
  });

  it("성공했지만 버전이 같으면 upToDate", () => {
    expect(classifyCliUpdate({ before: "2.1.285", after: "2.1.285", ok: true, output: "" })).toEqual({
      status: "upToDate",
    });
  });

  it("실패하면 마지막 출력 줄과 다음 행동", () => {
    const result = classifyCliUpdate({ before: "2.1.285", after: "2.1.285", ok: false, output: "a\nnetwork error\n" });
    expect(result.status).toBe("failed");
    expect(result.status === "failed" && result.message).toContain("network error");
    expect(result.status === "failed" && result.message).toContain("터미널에서 claude update");
  });

  it("패키지 관리자로 설치한 경우 그 도구로 업데이트하라고 안내", () => {
    const brew = classifyCliUpdate({ before: "2.1.0", after: "2.1.0", ok: false, output: "Use brew upgrade" });
    expect(brew.status === "failed" && brew.message).toContain("Homebrew");
    const npm = classifyCliUpdate({ before: "2.1.0", after: "2.1.0", ok: false, output: "installed via npm" });
    expect(npm.status === "failed" && npm.message).toContain("npm");
  });

  it("업데이트 뒤 버전을 읽지 못하면 실패로 봄", () => {
    expect(classifyCliUpdate({ before: "2.1.0", after: null, ok: true, output: "" }).status).toBe("failed");
  });
});

describe("billingModeOf", () => {
  it("구독 종류가 있으면 구독, 로그인했는데 없으면 API 키, 확인 못 하면 모름", () => {
    expect(billingModeOf({ loggedIn: true, subscriptionType: "max" })).toBe("subscription");
    expect(billingModeOf({ loggedIn: true, subscriptionType: null })).toBe("api");
    expect(billingModeOf({ loggedIn: false, subscriptionType: null })).toBe("unknown");
    expect(billingModeOf({ loggedIn: null, subscriptionType: "pro" })).toBe("unknown");
    expect(billingModeOf(null)).toBe("unknown");
  });
});

describe("searchedLabel (목업 12-03)", () => {
  it("로그인 셸 PATH는 말로, 경로는 그대로", () => {
    expect(searchedLabel("$PATH")).toBe("로그인 셸 PATH");
    expect(searchedLabel("/opt/homebrew/bin/claude")).toBe("/opt/homebrew/bin/claude");
  });
});

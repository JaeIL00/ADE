import { describe, expect, it } from "vitest";
import {
  branchOf,
  canCreate,
  checkFor,
  isChecking,
  nameFromPrompt,
  nameOfBranch,
  needsGeneratedName,
  sheetProblemOf,
} from "./new-workspace-model.mts";

const now = new Date(2026, 9, 20, 14, 5);

describe("이름", () => {
  it("영문 설명은 바로, 한글은 생성된 이름 → 시각", () => {
    expect(nameFromPrompt("Fix login token", null, now)).toBe("fix-login-token");
    expect(nameFromPrompt("로그인 토큰 만료", "fix-token-expiry", now)).toBe("fix-token-expiry");
    expect(nameFromPrompt("로그인 토큰 만료", null, now)).toBe("ws-1020-1405");
    expect(nameFromPrompt("로그인 토큰 만료", null, now, new Set(["ws-1020-1405"]))).toBe("ws-1020-1405-2");
    // 영문·생성된 이름은 그대로 (있는 브랜치면 그 브랜치로 만듦)
    expect(nameFromPrompt("Fix", null, now, new Set(["fix"]))).toBe("fix");
    expect(needsGeneratedName("로그인 토큰 만료")).toBe(true);
    expect(needsGeneratedName("")).toBe(false);
  });

  it("브랜치 ↔ 이름", () => {
    expect(branchOf("claude/", "fix")).toBe("claude/fix");
    expect(nameOfBranch("claude/fix")).toBe("fix");
  });
});

describe("sheetProblemOf", () => {
  it("커밋이 없으면 만들 수 없음 (E2)", () => {
    expect(canCreate(sheetProblemOf(false, "claude/x", null))).toBe(false);
  });

  it("다른 작업 공간이 쓰는 브랜치 (E3)", () => {
    expect(sheetProblemOf(true, "claude/x", { exists: true, usedBy: "re", valid: true })).toEqual({
      kind: "inUse",
      usedBy: "re",
    });
  });

  it("있는 브랜치는 안내만 하고 만들 수 있음", () => {
    const problem = sheetProblemOf(true, "claude/x", { exists: true, usedBy: null, valid: true });
    expect(problem).toEqual({ kind: "existing" });
    expect(canCreate(problem)).toBe(true);
  });

  it("잘못된 이름", () => {
    expect(sheetProblemOf(true, "a b", null)).toEqual({ kind: "invalid" });
  });
});

describe("브랜치 확인 대기", () => {
  const result = { exists: false, usedBy: "ws", valid: true };

  it("확인 전이거나 다른 브랜치 결과면 확인 중", () => {
    expect(isChecking("claude/a", null)).toBe(true);
    expect(isChecking("claude/b", { branch: "claude/a", check: result })).toBe(true);
    expect(isChecking("claude/a", { branch: "claude/a", check: result })).toBe(false);
  });

  it("다른 브랜치 결과는 쓰지 않음", () => {
    expect(checkFor("claude/b", { branch: "claude/a", check: result })).toBeNull();
    expect(checkFor("claude/a", { branch: "claude/a", check: result })).toEqual(result);
  });
});

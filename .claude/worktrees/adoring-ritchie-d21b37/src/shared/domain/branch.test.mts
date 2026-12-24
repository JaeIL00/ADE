import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  suggestBranchName,
  branchFromHead,
  gitDirFromFile,
  branchMatches,
  isBranchPattern,
  isProtectedBranch,
} from "./branch.mts";

describe("suggestBranchName", () => {
  it.each([
    ["Add login form", "feat/add-login-form"],
    ["로그인 폼 추가", "feat/로그인-폼-추가"],
    ["Fix: crash on ~/path (urgent!)", "feat/fix-crash-on-/path-urgent"],
    ["  ...  ", "feat/work"],
    ["", "feat/work"],
    ["a..b.lock", "feat/a.b"],
    ["x".repeat(60), `feat/${"x".repeat(40)}`],
  ])("%j → %s", (title, expected) => {
    expect(suggestBranchName(title)).toBe(expected);
    // 실제 git 규칙으로도 유효
    expect(() => execFileSync("git", ["check-ref-format", "--branch", expected])).not.toThrow();
  });
});

describe("branchFromHead · gitDirFromFile (목업 01-02)", () => {
  it("브랜치 이름, 분리된 HEAD는 커밋 7자리, 모르는 내용은 null", () => {
    expect(branchFromHead("ref: refs/heads/feat/login\n")).toBe("feat/login");
    expect(branchFromHead("3b7e2c1a9d41a0f3b7e2c1a9d41a0f3b7e2c1a9d\n")).toBe("3b7e2c1");
    expect(branchFromHead("garbage")).toBeNull();
  });

  it("worktree .git 파일의 gitdir", () => {
    expect(gitDirFromFile("gitdir: ../repo/.git/worktrees/a\n")).toBe("../repo/.git/worktrees/a");
    expect(gitDirFromFile("nope")).toBeNull();
  });
});

describe("보호 브랜치 패턴 (목업 12-13)", () => {
  it("* 는 / 안쪽 한 단계, ** 는 여러 단계, 나머지 글자는 그대로", () => {
    expect(branchMatches("release/*", "release/1.0")).toBe(true);
    expect(branchMatches("release/*", "release/1.0/hotfix")).toBe(false);
    expect(branchMatches("release/**", "release/1.0/hotfix")).toBe(true);
    expect(branchMatches("release/*", "release")).toBe(false);
    expect(branchMatches("hotfix-*", "hotfix-42")).toBe(true);
    // 점은 글자 그대로 (정규식 . 이 아님)
    expect(branchMatches("v1.0", "v1x0")).toBe(false);
    expect(branchMatches("develop", "develop")).toBe(true);
    expect(branchMatches("develop", "develop2")).toBe(false);
  });

  it("기본 보호 + 설정의 이름·패턴", () => {
    expect(isProtectedBranch("main", [])).toBe(true);
    expect(isProtectedBranch("release/2.1", ["release/*"])).toBe(true);
    expect(isProtectedBranch("feat/login", ["release/*"])).toBe(false);
    expect(isBranchPattern("release/*")).toBe(true);
    expect(isBranchPattern("develop")).toBe(false);
  });
});

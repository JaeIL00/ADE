import { describe, expect, it } from "vitest";
import {
  fallbackSlug,
  freeFallbackSlug,
  isValidBranchName,
  nameFromBranch,
  slugOf,
  takenNamesOf,
  uniqueSlug,
} from "./workspace-slug.mts";

describe("slugOf", () => {
  it("영문 단어를 -로, 40자 안에서 단어 경계로", () => {
    expect(slugOf("Fix the login token refresh!")).toBe("fix-the-login-token-refresh");
    expect(slugOf("a ".repeat(30))?.length).toBeLessThanOrEqual(40);
    expect(slugOf("README 영어 번역")).toBe("readme");
  });

  it("영문이 없으면 null", () => {
    expect(slugOf("로그인 토큰 만료")).toBeNull();
  });
});

it("대체 이름 ws-MMDD-HHmm", () => {
  expect(fallbackSlug(new Date(2026, 9, 20, 9, 5))).toBe("ws-1020-0905");
});

describe("freeFallbackSlug", () => {
  const now = new Date(2026, 9, 20, 9, 5);

  it("같은 분에 이미 있으면 -2, -3 (E3 충돌 방지)", () => {
    expect(freeFallbackSlug(now, new Set())).toBe("ws-1020-0905");
    expect(freeFallbackSlug(now, new Set(["ws-1020-0905"]))).toBe("ws-1020-0905-2");
    expect(freeFallbackSlug(now, new Set(["ws-1020-0905", "ws-1020-0905-2"]))).toBe("ws-1020-0905-3");
  });

  it("다른 분의 이름은 상관없음", () => {
    expect(freeFallbackSlug(now, new Set(["ws-1020-0904"]))).toBe("ws-1020-0905");
  });
});

describe("takenNamesOf", () => {
  it("접두어 아래 브랜치만 이름으로, detached(null) 제외", () => {
    const taken = takenNamesOf("claude/", ["main", "claude/ws-1020-0905", null, "feature/x", "claude/fix"]);
    expect([...taken].sort()).toEqual(["fix", "ws-1020-0905"]);
  });

  it("작업 공간 브랜치와 로컬 브랜치가 겹쳐도 한 번", () => {
    expect(takenNamesOf("claude/", ["claude/a", "claude/a"]).size).toBe(1);
  });

  it("시각 이름 회피와 함께 쓰면 쓰는 브랜치를 피함", () => {
    const taken = takenNamesOf("claude/", ["claude/ws-1020-0905"]);
    expect(freeFallbackSlug(new Date(2026, 9, 20, 9, 5, 40), taken)).toBe("ws-1020-0905-2");
  });
});

it("겹치면 -2, -3", () => {
  expect(uniqueSlug("a", new Set(["a", "a-2"]))).toBe("a-3");
  expect(uniqueSlug("b", new Set())).toBe("b");
});

describe("isValidBranchName", () => {
  it("옵션 주입·금지 문자 거부", () => {
    expect(isValidBranchName("claude/fix-login")).toBe(true);
    expect(isValidBranchName("-f")).toBe(false);
    expect(isValidBranchName("a..b")).toBe(false);
    expect(isValidBranchName("a b")).toBe(false);
    expect(isValidBranchName("a.lock")).toBe(false);
    expect(isValidBranchName("x@{1}")).toBe(false);
  });
});

it("브랜치 → 이름", () => {
  expect(nameFromBranch("claude/token-refresh")).toBe("token-refresh");
});

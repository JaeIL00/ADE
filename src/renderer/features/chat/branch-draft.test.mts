import { describe, expect, it } from "vitest";
import { branchDraftOf, slugSelection } from "./branch-draft.mts";

describe("branchDraftOf", () => {
  it("비었음 · 이미 있음 · 만들 수 있음 (앞뒤 공백은 무시)", () => {
    expect(branchDraftOf("  ", ["main"])).toEqual({ kind: "empty" });
    expect(branchDraftOf(" feat/login ", ["main", "feat/login"])).toEqual({ kind: "exists", name: "feat/login" });
    expect(branchDraftOf("feat/login-2", ["main", "feat/login"])).toEqual({ kind: "ok", name: "feat/login-2" });
  });
});

describe("slugSelection", () => {
  it("마지막 / 뒤만, 접두어가 없으면 전체", () => {
    expect(slugSelection("feat/login-form")).toEqual([5, 15]);
    expect(slugSelection("hotfix")).toEqual([0, 6]);
  });
});

import { describe, expect, it } from "vitest";
import type { PullRequestInfo } from "./pr.mts";
import { type ShipInput, buildFixChecksRequest, shipStatusOf } from "./ship-status.mts";

const input: ShipInput = {
  branch: "claude/token-refresh",
  base: "main",
  uncommitted: 0,
  commitsAhead: 0,
  behindBase: 0,
  hasUpstream: false,
  unpushed: 0,
  noRemote: false,
  pr: null,
  isWorkspace: true,
};

const pr = (patch: Partial<PullRequestInfo> = {}): PullRequestInfo => ({
  number: 43,
  title: "토큰 갱신",
  state: "open",
  url: "https://github.com/o/r/pull/43",
  checks: null,
  review: null,
  ...patch,
});

// 단계 문구만 뽑아 비교
const labels = (value: ShipInput): readonly string[] | undefined =>
  shipStatusOf(value)?.steps.map((step) => `${step.state}:${step.label}`);

describe("shipStatusOf (목업 17-15 변형)", () => {
  it("깨끗한 기준 브랜치면 숨김", () => {
    expect(shipStatusOf({ ...input, branch: "main" })).toBeNull();
  });

  it("커밋도 변경도 없는 새 브랜치면 숨김", () => {
    expect(shipStatusOf(input)).toBeNull();
  });

  it("① 변경만 있음 → 커밋", () => {
    const value = { ...input, branch: "feat/login-form", uncommitted: 3, hasUpstream: true };
    expect(labels(value)).toEqual(["active:커밋 안 한 파일 3", "idle:푸시", "idle:PR"]);
    expect(shipStatusOf(value)?.next).toEqual({ kind: "commit" });
  });

  it("② 커밋됨·안 올림 → 푸시 ↑2 (upstream 없으면 기준 대비 커밋 수)", () => {
    const value = { ...input, commitsAhead: 2 };
    expect(labels(value)).toEqual(["done:커밋 2", "active:안 올린 커밋 2", "idle:PR"]);
    expect(shipStatusOf(value)?.next).toEqual({ kind: "push", count: 2 });
  });

  it("③ 푸시됨·PR 없음 → PR 만들기", () => {
    const value = { ...input, commitsAhead: 2, hasUpstream: true };
    expect(labels(value)).toEqual(["done:커밋 2", "done:푸시됨", "active:PR 없음"]);
    expect(shipStatusOf(value)?.next).toEqual({ kind: "createPr" });
  });

  it("PR 조회가 아직이면 'PR 없음'·PR 만들기를 권하지 않음", () => {
    const value = { ...input, commitsAhead: 2, hasUpstream: true, prKnown: false };
    expect(labels(value)?.[2]).toBe("idle:PR");
    expect(shipStatusOf(value)?.next).toBeNull();
  });

  it("④ PR 열림·검사 중 → PR 보기", () => {
    const value = {
      ...input,
      commitsAhead: 2,
      hasUpstream: true,
      pr: pr({ checks: { passed: 1, failed: 0, pending: 2 } }),
    };
    expect(labels(value)).toEqual(["done:커밋 2", "done:푸시됨", "active:PR #43 · 검사 1/3"]);
    expect(shipStatusOf(value)?.next).toEqual({ kind: "viewPr" });
  });

  it("⑤ PR 뒤 새 변경 → 다시 커밋", () => {
    const value = {
      ...input,
      uncommitted: 1,
      commitsAhead: 2,
      hasUpstream: true,
      pr: pr({ checks: { passed: 3, failed: 0, pending: 0 } }),
    };
    expect(labels(value)).toEqual(["warn:새 변경 1 · PR에 없음", "done:푸시됨", "done:PR #43 · 검사 통과"]);
    expect(shipStatusOf(value)?.next).toEqual({ kind: "commit" });
  });

  it("⑥ PR 병합됨 → 작업 공간은 보관", () => {
    const value = { ...input, commitsAhead: 1, hasUpstream: true, pr: pr({ number: 42, state: "merged" }) };
    expect(labels(value)).toEqual(["done:커밋 1", "done:푸시됨", "done:PR #42 병합됨"]);
    expect(shipStatusOf(value)?.next).toEqual({ kind: "archive" });
  });

  it("⑦ PR 병합됨 → 단일 작업은 기준 브랜치로 전환", () => {
    const value = {
      ...input,
      isWorkspace: false,
      commitsAhead: 1,
      hasUpstream: true,
      pr: pr({ state: "merged" }),
    };
    expect(shipStatusOf(value)?.next).toEqual({ kind: "switchToBase", base: "main" });
  });

  it("⑧ 검사 실패 → Claude에게 고쳐 달라고 하기", () => {
    const value = {
      ...input,
      commitsAhead: 2,
      hasUpstream: true,
      pr: pr({ checks: { passed: 2, failed: 1, pending: 0, failedNames: ["test"] } }),
    };
    expect(labels(value)).toEqual(["done:커밋 2", "done:푸시됨", "fail:PR #43 · 검사 실패 1"]);
    expect(shipStatusOf(value)?.next).toEqual({ kind: "fixChecks", failedNames: ["test"] });
  });

  it("원격이 없으면 푸시·PR을 권하지 않음", () => {
    const value = { ...input, commitsAhead: 2, noRemote: true };
    expect(labels(value)).toEqual(["done:커밋 2", "idle:푸시", "idle:PR"]);
    expect(shipStatusOf(value)?.next).toBeNull();
  });

  it("기준 브랜치 자신에서는 PR을 권하지 않음", () => {
    const value = { ...input, branch: "main", commitsAhead: 0, hasUpstream: true, unpushed: 1 };
    expect(shipStatusOf(value)?.next).toEqual({ kind: "push", count: 1 });
    expect(labels({ ...value, unpushed: 0, uncommitted: 1 })?.[2]).toBe("idle:PR");
  });
});

describe("buildFixChecksRequest", () => {
  it("실패한 검사 이름과 PR 주소", () => {
    expect(buildFixChecksRequest(pr(), ["test", "lint"])).toBe(
      "PR #43의 검사가 실패했습니다: test, lint\nPR: https://github.com/o/r/pull/43\n실패한 검사의 로그를 확인해 원인을 찾아 고치고, 커밋한 뒤 푸시해 주세요.",
    );
  });
});

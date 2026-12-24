import { describe, expect, it } from "vitest";
import { type Plan, newPlan, startPlan, withDraft } from "#shared/domain/plan.mts";
import type { PullRequestInfo } from "#shared/domain/pr.mts";
import type { ReviewRecord } from "#shared/domain/review-record.mts";
import { EMPTY_LEDGER, entryIdOf, withMerge } from "#shared/domain/task-ledger.mts";
import { handCloseEntryOf, mergeEntryOf, mergeGateFor, mergeInputOf, planEntryIdOf } from "./merge-input.mts";

const facts = { tree: "t1", head: "h1", uncommitted: false, changed: ["src/a.mts"], scriptsChanged: false };

const pr = (checks: PullRequestInfo["checks"] = null): PullRequestInfo => ({
  number: 42,
  title: "로그인 폼",
  state: "open",
  url: "https://github.com/o/r/pull/42",
  checks,
  review: null,
});

const record = (patch: Partial<ReviewRecord>): ReviewRecord => ({
  rounds: 0,
  reviewedSha: "",
  findings: { kind: "unchecked" },
  openImportant: [],
  session: null,
  pendingSha: null,
  ...patch,
});

const plan: Plan = startPlan(withDraft(newPlan("검사 성능 로깅", 1), ["구현"], []));

const gateOf = mergeGateFor;

describe("mergeInputOf: 계획 없음", () => {
  const base = { plan: null, pr: pr(), facts, unpushed: 0, viewed: null };

  it("로컬 검증이 지금 HEAD·깨끗한 트리면 검사 결과로", () => {
    const gate = gateOf({ ...base, record: record({ localCheck: { sha: "h1", passed: true } }) });
    expect(gate.blocks).toEqual([]);
    expect(gate.passed).toContain("검사 1개 통과");
  });

  it("로컬 검증 HEAD가 다르거나 트리가 더러우면 안 돌린 것", () => {
    const stale = record({ localCheck: { sha: "h0", passed: true } });
    expect(mergeInputOf({ ...base, record: stale }).checks).toBeNull();
    expect(gateOf({ ...base, record: stale }).blocks).toContain("검사를 아직 돌리지 않았어요");
    const dirty = { ...facts, uncommitted: true };
    expect(
      mergeInputOf({ ...base, facts: dirty, record: record({ localCheck: { sha: "h1", passed: true } }) }).checks,
    ).toBeNull();
  });

  it("트리 지문을 못 읽어도 HEAD로 거른 결과는 지금 것 (알 수 없음으로 막지 않음)", () => {
    const gate = gateOf({
      ...base,
      facts: { ...facts, tree: null },
      record: record({ localCheck: { sha: "h1", passed: true } }),
    });
    expect(gate.blocks).toEqual([]);
    expect(gate.passed).toContain("검사 1개 통과");
  });

  it("실패한 로컬 검증은 막음", () => {
    const gate = gateOf({ ...base, record: record({ localCheck: { sha: "h1", passed: false } }) });
    expect(gate.blocks).toContain("검사 실패: 로컬 검증");
  });

  it("끝난 CI 체크는 검사 결과로, 도는 중이면 CI가 도는 중이라고 막음", () => {
    const failed = gateOf({
      ...base,
      pr: pr({ passed: 2, failed: 1, pending: 0, failedNames: ["build"] }),
      record: null,
    });
    expect(failed.blocks).toContain("검사 실패: CI build");
    const green = gateOf({ ...base, pr: pr({ passed: 3, failed: 0, pending: 0 }), record: null });
    expect(green.blocks).toEqual([]);
    const running = { ...base, pr: pr({ passed: 1, failed: 0, pending: 1 }), record: null };
    expect(mergeInputOf(running).checks).toBeNull();
    expect(gateOf(running).blocks).toEqual(["CI가 아직 도는 중이에요"]);
    // 로컬 검증이 통과해도 CI가 끝나기 전에는 막음
    const local = { ...running, record: record({ localCheck: { sha: "h1", passed: true } }) };
    expect(gateOf(local).blocks).toEqual(["CI가 아직 도는 중이에요"]);
  });

  it("리뷰를 받았지만 고치는 중·확인 전이면 리뷰 안 받음이 아니라 그 상태로 경고", () => {
    const local = { localCheck: { sha: "h1", passed: true } };
    const fixing = gateOf({ ...base, record: record({ ...local, rounds: 1, findings: { kind: "fixing" } }) });
    expect(fixing.warnings).toContain("리뷰 지적을 고치는 중이에요");
    expect(fixing.warnings).not.toContain("이 작업은 리뷰를 받지 않았어요");
    const unchecked = gateOf({ ...base, record: record({ ...local, rounds: 1 }) });
    expect(unchecked.warnings).toContain("리뷰 결과를 아직 확인하지 않았어요");
    expect(unchecked.warnings).not.toContain("이 작업은 리뷰를 받지 않았어요");
    // 한 번도 끝난 리뷰가 없으면 그대로 리뷰 안 받음
    expect(gateOf({ ...base, record: record(local) }).warnings).toContain("이 작업은 리뷰를 받지 않았어요");
  });

  it("리뷰 기록이 없으면 리뷰 안 받음 경고, 남은 중요 지적은 막음", () => {
    const none = gateOf({ ...base, record: record({ localCheck: { sha: "h1", passed: true } }) });
    expect(none.warnings).toContain("이 작업은 리뷰를 받지 않았어요");
    const counted = record({
      rounds: 1,
      reviewedSha: "h1",
      findings: { kind: "counted", important: 2 },
      localCheck: { sha: "h1", passed: true },
    });
    const gate = gateOf({ ...base, record: counted });
    expect(gate.blocks).toContain("고치지 않은 중요 지적 2개가 있어요");
    expect(gate.warnings).not.toContain("이 작업은 리뷰를 받지 않았어요");
  });

  it("고위험 파일은 이 창에서 연 것만 뺌", () => {
    const risky = { ...facts, changed: [".github/workflows/ci.yml"] };
    const input = { ...base, facts: risky, record: null };
    expect(gateOf(input).mustView).toEqual([".github/workflows/ci.yml"]);
    expect(gateOf({ ...input, viewed: { tree: "t1", paths: [".github/workflows/ci.yml"] } }).mustView).toEqual([]);
  });
});

describe("mergeInputOf: 계획 있음", () => {
  it("계획의 검사·리뷰·연 파일을 쓰고, 리뷰 행을 숨기면 리뷰 경고 없음", () => {
    const checked: Plan = {
      ...plan,
      checks: {
        results: [{ command: "npm test", passed: true, exitCode: 0, tail: "", ms: 1 }],
        tree: "t1",
        head: "h1",
        at: 1,
      },
    };
    const input = {
      plan: checked,
      record: record({ localCheck: { sha: "h1", passed: false } }),
      pr: pr(),
      facts,
      unpushed: 0,
      viewed: null,
    };
    expect(gateOf(input).blocks).toEqual([]);
    expect(gateOf(input).warnings).toContain("이 작업은 리뷰를 받지 않았어요");
    expect(gateOf({ ...input, plan: { ...checked, hiddenFinish: ["review"] } }).warnings).toEqual([]);
  });

  it("안 올린 커밋은 PR 병합을 막음", () => {
    expect(gateOf({ plan, record: null, pr: pr(), facts, unpushed: 1, viewed: null }).blocks).toContain(
      "커밋·푸시하지 않은 변경이 있어요 · 확인한 코드가 병합 대상에 아직 없어요",
    );
  });
});

describe("원장 기록", () => {
  it("병합 기록: 계획이 있으면 목표·채택한 지적, 없으면 PR 제목", () => {
    const adopted = {
      ...plan,
      adopted: [{ kind: "secret", title: "비밀", severity: "important" as const, where: null }],
    };
    const entry = mergeEntryOf({
      plan: adopted,
      branch: "feat/a",
      pr: pr(),
      base: "main",
      head: "h1",
      bypass: null,
      now: 5,
    });
    expect(entry).toMatchObject({ id: "feat/a#42", goal: "검사 성능 로깅", mergedAt: 5, findings: adopted.adopted });
    expect(
      mergeEntryOf({ plan: null, branch: "feat/a", pr: pr(), base: "main", head: null, bypass: "급함", now: 5 }),
    ).toMatchObject({
      goal: "로그인 폼",
      findings: [],
      bypass: "급함",
    });
  });

  it("작업 공간 병합은 계획마다 따로 남고, PR 병합은 PR 번호 하나 (ADE 병합·병합 감지가 한 번만)", () => {
    const merge = (p: Plan | null, now: number, number: number | null = null) =>
      mergeEntryOf({
        plan: p,
        branch: "feat/a",
        pr: number === null ? null : { number, title: "t" },
        base: "main",
        head: null,
        bypass: null,
        now,
      });
    const two = withMerge(withMerge(EMPTY_LEDGER, merge(plan, 5)), merge({ ...plan, createdAt: 9 }, 10));
    expect(two.entries.map((e) => e.id)).toEqual([planEntryIdOf("feat/a", plan), "feat/a#local@9"]);
    expect(withMerge(EMPTY_LEDGER, merge(null, 7)).entries[0]?.id).toBe("feat/a#local@7");
    const pr42 = withMerge(withMerge(EMPTY_LEDGER, merge(plan, 5, 42)), merge(plan, 6, 42));
    expect(pr42.entries.map((e) => e.id)).toEqual(["feat/a#42"]);
  });

  it("손으로 닫은 계획은 mergedAt null, 계획마다 따로 남고 같은 PR 병합 기록이 있으면 남기지 않음", () => {
    const closed = handCloseEntryOf(EMPTY_LEDGER, plan, "main", "main");
    expect(closed).toMatchObject({ mergedAt: null, goal: "검사 성능 로깅", pr: null });
    expect(closed?.id).not.toBe(entryIdOf("main", null));
    expect(handCloseEntryOf(EMPTY_LEDGER, { ...plan, createdAt: 2 }, "main", "main")?.id).not.toBe(closed?.id);
    const merged = withMerge(
      EMPTY_LEDGER,
      mergeEntryOf({ plan, branch: "feat/a", pr: pr(), base: "main", head: null, bypass: null, now: 5 }),
    );
    expect(handCloseEntryOf(merged, { ...plan, pr: 42 }, "feat/a", "main")).toBeNull();
    expect(closed?.id).not.toBe(planEntryIdOf("main", plan));
  });
});

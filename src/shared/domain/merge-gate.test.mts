import { describe, expect, it } from "vitest";
import { canBypass, canMerge, mergeGateOf } from "./merge-gate.mts";
import type { PlanChecks } from "./plan.mts";
import type { Finding, TaskReview } from "./task-review.mts";
import { riskOf } from "./task-risk.mts";

const result = (command: string, passed: boolean) => ({ command, passed, exitCode: passed ? 0 : 1, tail: "", ms: 1 });
const checksOf = (results: PlanChecks["results"], tree: string | null = "t1"): PlanChecks => ({
  results,
  tree,
  head: null,
  at: 1,
});
const allPass = checksOf([result("npm run typecheck", true), result("npm test", true), result("npm run lint", true)]);

describe("병합 판정 (검사 결과 기준)", () => {
  const done: TaskReview = {
    state: "done",
    round: 1,
    chat: null,
    target: "h",
    skills: [],
    findings: [],
    sentAt: null,
    pending: 0,
  };
  const important = (id: string): Finding => ({
    id,
    severity: "important",
    title: id,
    where: null,
    skill: null,
    criterion: null,
    kind: null,
    verdict: "fix",
    reason: null,
  });
  const base = {
    checks: allPass,
    tree: "t1",
    risk: riskOf(["src/a.mts"], false),
    review: done,
    reviewExpected: true,
    reviewTarget: "h",
    scriptsChanged: false,
    unshipped: false,
    viewed: null,
  };

  it("모두 통과·fresh면 병합 가능, 통과 줄에 검사 개수", () => {
    const gate = mergeGateOf(base);
    expect(gate.blocks).toEqual([]);
    expect(gate.passed).toContain("검사 3개 통과");
    expect(canMerge(gate)).toBe(true);
  });

  it("실패한 검사는 명령마다 막음", () => {
    const checks = checksOf([
      result("npm run lint", false),
      result("npm test", true),
      result("npm run typecheck", false),
    ]);
    const gate = mergeGateOf({ ...base, checks });
    expect(gate.blocks).toEqual(["검사 실패: npm run lint", "검사 실패: npm run typecheck"]);
    expect(gate.passed.some((line) => line.startsWith("검사"))).toBe(false);
  });

  it("검사를 안 돌렸으면 막음 (null이거나 결과가 없을 때)", () => {
    expect(mergeGateOf({ ...base, checks: null }).blocks).toEqual(["검사를 아직 돌리지 않았어요"]);
    expect(mergeGateOf({ ...base, checks: checksOf([]) }).blocks).toEqual(["검사를 아직 돌리지 않았어요"]);
  });

  it("검사 뒤 파일이 바뀌면(stale) 막음", () => {
    const gate = mergeGateOf({ ...base, tree: "t2" });
    expect(gate.blocks).toEqual(["검사 뒤 파일이 바뀌었어요"]);
    expect(gate.passed.some((line) => line.startsWith("검사"))).toBe(false);
  });

  it("작업 트리 지문을 모르면 막음 (둘 다 null이어도 통과로 세지 않음)", () => {
    const unknown = "검사한 코드와 지금 코드가 같은지 알 수 없어요";
    expect(mergeGateOf({ ...base, tree: null }).blocks).toEqual([unknown]);
    const both = mergeGateOf({ ...base, checks: checksOf(allPass.results, null), tree: null });
    expect(both.blocks).toEqual([unknown]);
    expect(both.passed.some((line) => line.startsWith("검사"))).toBe(false);
  });

  it("검사 실패·중요 지적은 막고, 사유가 있으면 우회", () => {
    const gate = mergeGateOf({
      ...base,
      checks: checksOf([result("npm test", false)]),
      review: { ...done, findings: [important("a"), important("b")] },
    });
    expect(gate.blocks).toEqual(["검사 실패: npm test", "고치지 않은 중요 지적 2개가 있어요"]);
    expect(canMerge(gate)).toBe(false);
    expect(canBypass(gate, " ")).toBe(false);
    expect(canBypass(gate, "서버 장애")).toBe(true);
  });

  it("커밋·푸시하지 않은 변경은 막음", () => {
    const gate = mergeGateOf({ ...base, unshipped: true });
    expect(gate.blocks[0]).toContain("커밋·푸시");
  });

  it("고위험은 위험 파일을 열어 봐야 병합 가능, scripts 변경은 경고만", () => {
    const risk = riskOf(["src/api/auth.mts"], true);
    const gate = mergeGateOf({ ...base, risk, scriptsChanged: true });
    expect(gate.mustView).toEqual(["src/api/auth.mts", "package.json"]);
    expect(gate.warnings[0]).toContain("scripts");
    expect(canMerge(gate)).toBe(false);
    const viewed = { tree: "t1", paths: ["src/api/auth.mts", "package.json"] };
    expect(canMerge(mergeGateOf({ ...base, risk, scriptsChanged: true, viewed }))).toBe(true);
    // 다른 트리에서 연 파일은 무효
    expect(mergeGateOf({ ...base, risk, viewed: { ...viewed, tree: "t0" } }).mustView).toHaveLength(2);
  });

  it("이유를 남긴 중요 지적 기각은 막지 않고, 건너뛴 리뷰는 경고 (Q-1·Q-4)", () => {
    const noReason = { ...important("a"), verdict: "dismiss" as const };
    expect(mergeGateOf({ ...base, review: { ...done, findings: [noReason] } }).blocks).toEqual([
      "고치지 않은 중요 지적 1개가 있어요",
    ]);
    const withReason = mergeGateOf({
      ...base,
      review: { ...done, findings: [{ ...noReason, reason: "테스트용 더미 값" }] },
    });
    expect(withReason.blocks).toEqual([]);
    expect(withReason.warnings).toEqual(["중요 지적 1개를 이유를 남기고 기각했어요"]);
    expect(mergeGateOf({ ...base, review: { ...done, state: "skipped" } }).warnings[0]).toContain("건너뛰었어요");
    expect(mergeGateOf({ ...base, reviewTarget: "h2" }).warnings).toEqual(["리뷰 뒤에 코드가 바뀌었어요"]);
  });
});

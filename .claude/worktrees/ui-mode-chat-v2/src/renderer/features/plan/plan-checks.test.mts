import { describe, expect, it } from "vitest";
import { type PlanChecks, newPlan, setStepStatus, withDraft } from "#shared/domain/plan.mts";
import { checkCommandsOf, checkRowOf, fixStepOf } from "./plan-checks.mts";

const pass = { command: "npm run typecheck", passed: true, exitCode: 0, tail: "", ms: 1 };
const fail = { command: "npm run lint", passed: false, exitCode: 1, tail: "error", ms: 1 };
const checks: PlanChecks = { results: [pass, fail], tree: "t1", head: "abc", at: 1_000 };

describe("checkRowOf", () => {
  it("결과가 지금 트리 것이면 명령마다 통과·실패, 요약은 이름 · 시각", () => {
    const row = checkRowOf(checks, "t1", null, 2_000);
    expect(row.lines.map((line) => line.text)).toEqual(["통과", "실패"]);
    expect(row.lines[1]?.tail).toBe("error");
    expect([row.summary, row.brief, row.tone]).toEqual([
      "typecheck 통과 · lint 실패 · 방금",
      "lint 실패 · 방금",
      "danger",
    ]);
  });

  it("트리가 바뀌면 변경 전 결과, 트리를 모르면 변경 여부를 알 수 없어요", () => {
    const stale = checkRowOf(checks, "t2", null, 2_000);
    expect([stale.lines.map((line) => line.state), stale.summary, stale.tone]).toEqual([
      ["stale", "stale"],
      "typecheck 통과 · lint 실패 · 변경 전 결과",
      "muted",
    ]);
    // 둘 다 null이어도 맞다고 보지 않음
    expect(checkRowOf({ ...checks, tree: null }, null, null, 2_000).brief).toBe("lint 실패 · 변경 여부를 알 수 없어요");
    // 지금 지문을 못 읽어도 (읽는 중·계산 실패) 바뀐 것으로 보지 않음
    expect(checkRowOf(checks, null, null, 2_000).brief).toBe("lint 실패 · 변경 여부를 알 수 없어요");
  });

  it("실행 중이면 돌리는 명령마다 실행 중, 결과가 없으면 아직", () => {
    const running = checkRowOf(checks, "t1", ["npm test"], 2_000);
    expect([running.lines, running.summary, running.tone]).toEqual([
      [{ command: "npm test", state: "running", text: "실행 중", tail: null }],
      "실행 중",
      "info",
    ]);
    expect(checkRowOf(null, "t1", null, 0).summary).toBe("아직");
    expect(checkRowOf({ ...checks, results: [pass] }, "t1", null, 2_000).brief).toBe("모두 통과 · 방금");
  });
});

describe("checkCommandsOf", () => {
  it("설정 명령 뒤에 계획 명령, 중복 빼고 10개까지", () => {
    expect(checkCommandsOf(["npm test", "npm run lint"], ["npm test", "npx playwright test"])).toEqual([
      "npm test",
      "npm run lint",
      "npx playwright test",
    ]);
    expect(
      checkCommandsOf(
        Array.from({ length: 8 }, (_, i) => `a${i}`),
        ["b1", "b2", "b3"],
      ),
    ).toHaveLength(10);
  });
});

describe("fixStepOf", () => {
  it("마지막 진행·끝 사용자 단계, 없으면 검증", () => {
    const plan = withDraft(newPlan("목표", 1), ["조사", "구현", "테스트"], []);
    expect(fixStepOf(setStepStatus(setStepStatus(plan, "s1", "done"), "s2", "done"))).toEqual({
      step: "s2",
      label: "2 구현",
    });
    expect(fixStepOf(setStepStatus(plan, "s1", "waiting"))).toEqual({ step: "verify", label: "검증" });
  });
});

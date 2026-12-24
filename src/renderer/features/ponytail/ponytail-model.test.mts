import { describe, expect, it } from "vitest";
import { csvRow } from "#shared/vendor/ponytail/metrics.mts";
import { initialBand } from "../../stores/ponytail-band.mts";
import { shownLevel, snapshotOf, taskNameOf } from "./ponytail-model.mts";

describe("ponytail 모델", () => {
  it("캡슐 레벨: 훅 확정 > 탭에서 고른 값 > 기본 레벨", () => {
    expect(shownLevel({ confirmed: null, planned: null, defaultLevel: "full" })).toBe("full");
    expect(shownLevel({ confirmed: null, planned: "lite", defaultLevel: "full" })).toBe("lite");
    expect(shownLevel({ confirmed: "ultra", planned: "lite", defaultLevel: "full" })).toBe("ultra");
  });

  it("작업 이름: 제목, 없으면 명령이 아닌 첫 프롬프트 첫 줄", () => {
    expect(taskNameOf("정렬 버그", ["/ponytail lite"])).toBe("정렬 버그");
    expect(taskNameOf(null, ["/ponytail lite", null, "목록 정렬 고쳐줘\n자세히"])).toBe("목록 정렬 고쳐줘");
    expect(taskNameOf(null, [])).toBe("");
  });

  it("원장 행은 CLI 밴드와 같은 형식 (PT-23, 11.2)", () => {
    const band = {
      ...initialBand,
      spent: 1.234,
      turns: 2,
      turnCosts: [0.2, 1.034],
      busyMs: 90_000,
      tests: { state: "pass" as const, passed: 3 },
      reused: 1,
      created: 2,
      openCallers: ["src/a.ts:3"],
    };
    const row = snapshotOf(band, {
      session: "abcdef123456",
      startedAt: 0,
      name: "작업, 이름",
      model: "m",
      level: "full",
    });
    expect(csvRow({ ...row, project: "app" })).toMatch(
      /^abcdef12-0,[^,]+,app,"작업, 이름",1\.23,2,1\.5,0,0,33,1,2,1,3 passed,full,m$/,
    );
  });
});

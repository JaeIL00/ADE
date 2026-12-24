import { describe, expect, it } from "vitest";
import { otherChangesOf, recordTurnChanges } from "./other-changes.mts";

describe("otherChangesOf (목업 14-03)", () => {
  it("편집·작성 도구가 건드린 파일과 Git 내부를 빼고, 중복 없이 정렬", () => {
    expect(
      otherChangesOf(
        ["package.json", "src/a.ts", "package-lock.json", "package.json", ".git/index", ".git"],
        ["src/a.ts"],
      ),
    ).toEqual(["package-lock.json", "package.json"]);
    expect(otherChangesOf(["src/a.ts"], ["src/a.ts"])).toEqual([]);
  });
});

describe("recordTurnChanges", () => {
  it("같은 경로는 한 번만 (npm install처럼 같은 파일 이벤트가 수천 번 와도 목록이 불지 않게)", () => {
    const first = recordTurnChanges({}, "t1", ["a", "b", "a"], ["t1"]);
    const second = recordTurnChanges(first, "t1", ["b", "c"], ["t1"]);
    expect(second).toEqual({ t1: ["a", "b", "c"] });
  });

  it("옛 상태로 다시 불러도 그 상태 기준 (내부 캐시가 새 상태의 경로를 섞지 않음)", () => {
    const old = recordTurnChanges({}, "t1", ["a"], ["t1"]);
    recordTurnChanges(old, "t1", ["b"], ["t1"]);
    expect(recordTurnChanges(old, "t1", ["b"], ["t1"])).toEqual({ t1: ["a", "b"] });
  });

  it("새 경로가 없으면 같은 객체 (구독자가 다시 그리지 않게)", () => {
    const state = recordTurnChanges({}, "t1", ["a"], ["t1"]);
    expect(recordTurnChanges(state, "t1", ["a"], ["t1"])).toBe(state);
  });

  it("대화 창에서 잘려 나간 턴의 기록은 버림", () => {
    const state = { old: ["x"], t1: ["a"] };
    expect(recordTurnChanges(state, "t2", ["b"], ["t1", "t2"])).toEqual({ t1: ["a"], t2: ["b"] });
  });

  it("큰 변경 묶음도 선형 (경로 5만 개를 묶음 500번으로)", () => {
    const started = performance.now();
    const state = [...Array(500).keys()].reduce<Readonly<Record<string, readonly string[]>>>(
      (acc, batch) =>
        recordTurnChanges(
          acc,
          "t1",
          [...Array(100).keys()].map((i) => `f${batch}-${i}`),
          ["t1"],
        ),
      {},
    );
    expect(state["t1"]).toHaveLength(50_000);
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});

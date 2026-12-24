import { describe, expect, it } from "vitest";
import { filterSuggested } from "./review-skills.mts";

describe("리뷰 스킬 모델 제안", () => {
  const skills = [
    { name: "perf-review", description: "성능" },
    { name: "code-review", description: "코드" },
    { name: "a11y-review", description: "접근성" },
  ];

  it("목록에 있고 아직 안 고른 것만, 최대 2개", () => {
    const output = {
      suggested: [
        { name: "/perf-review", reason: "렌더 경로 변경" },
        { name: "code-review", reason: "이미 고름" },
        { name: "made-up", reason: "없는 스킬" },
        { name: "perf-review", reason: "중복" },
        { name: "a11y-review", reason: "폼 변경" },
        { name: "x", reason: 1 },
      ],
    };
    expect(filterSuggested(output, skills, ["code-review"])).toEqual([
      { name: "perf-review", reason: "렌더 경로 변경" },
      { name: "a11y-review", reason: "폼 변경" },
    ]);
    expect(filterSuggested(null, skills, [])).toEqual([]);
  });
});

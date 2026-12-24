import { describe, expect, it } from "vitest";
import type { SkillEntry } from "#shared/domain/skill.mts";
import { hasMattSkills, shortName, skillHintOf, stageMenusOf } from "./skill-flow.mts";

const entry = (name: string): SkillEntry => ({ name, description: "", argumentHint: "", source: "plugin" });

describe("작업 흐름 단계 메뉴", () => {
  it("설치된 스킬만 단계 순서대로, 빈 단계는 뺌", () => {
    const menus = stageMenusOf([
      entry("mattpocock-skills:pr"),
      entry("mattpocock-skills:grill-me"),
      entry("ponytail:ponytail-review"),
      entry("code-review:code-review"),
    ]);
    expect(menus.map((stage) => [stage.id, stage.entries.map((item) => item.name)])).toEqual([
      ["ideate", ["mattpocock-skills:grill-me"]],
      ["review", ["ponytail:ponytail-review"]],
      ["ship", ["mattpocock-skills:pr"]],
    ]);
  });

  it("Matt 플러그인 없으면 ponytail 리뷰만 남음", () => {
    const installed = [entry("ponytail:ponytail-audit"), entry("grill-me")];
    expect(hasMattSkills(installed)).toBe(false);
    expect(stageMenusOf(installed).map((stage) => stage.id)).toEqual(["review"]);
  });

  it("짧은 이름은 접두사를 뺌", () => {
    expect(shortName("mattpocock-skills:to-spec")).toBe("to-spec");
    expect(shortName("retro")).toBe("retro");
  });
});

describe("스킬 한국어 설명", () => {
  it("작업 흐름 띠 스킬은 한국어, 모르는 스킬은 null", () => {
    expect(skillHintOf("mattpocock-skills:tdd")).toBe("테스트 먼저 쓰고 구현 (레드-그린-리팩터)");
    expect(skillHintOf("ponytail:ponytail-review")).toBe("변경이 맞는지·안전한지·꼭 필요한지 리뷰");
    expect(skillHintOf("someone:unknown")).toBeNull();
  });
});

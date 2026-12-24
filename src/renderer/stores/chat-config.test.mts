import { describe, expect, it } from "vitest";
import { FALLBACK_MODELS } from "#shared/domain/models.mts";
import { effortChangeOf, effortOptionsOf, modelChangeNotice, nextPermissionMode, withModel } from "./chat-config.mts";

describe("chat-config", () => {
  it("⇧Tab 순환: 기본 → 편집 자동 승인 → Plan → Auto → 기본 (전체 허용 제외)", () => {
    expect(["default", "acceptEdits", "plan", "auto"].map((mode) => nextPermissionMode(mode as never))).toEqual([
      "acceptEdits",
      "plan",
      "auto",
      "default",
    ]);
    expect(nextPermissionMode("bypassPermissions")).toBe("default");
  });

  it("effort 없는 모델로 바꾸면 null, 돌아오면 high", () => {
    const base = { model: "opus", effort: "max" as const, thinking: true, permissionMode: "default" as const };
    const haiku = withModel(base, FALLBACK_MODELS, "haiku");
    expect(haiku.effort).toBeNull();
    expect(withModel(haiku, FALLBACK_MODELS, "opus").effort).toBe("high");
    expect(withModel(base, FALLBACK_MODELS, "sonnet").effort).toBe("max");
  });
});

describe("modelChangeNotice (목업 07-09b)", () => {
  const [opus] = FALLBACK_MODELS.filter((option) => option.value === "opus");
  const models = [
    { ...opus, value: "opus", label: "Opus", family: "Opus", version: "5.5" },
    {
      ...opus,
      value: "sonnet",
      label: "Sonnet",
      family: "Sonnet",
      version: "5",
      efforts: ["low", "medium", "high"] as const,
    },
  ] as unknown as typeof FALLBACK_MODELS;
  const before = { model: "opus", effort: "max" as const, thinking: true, permissionMode: "default" as const };
  const after = withModel(before, models, "sonnet");

  it("응답 중이면 다음 턴부터 적용 + 이전 모델로 끝까지, effort를 낮췄으면 함께", () => {
    expect(modelChangeNotice(before, after, true, models)).toEqual({
      title: "다음 턴부터 Sonnet 5",
      description:
        "지금 응답은 이전 모델(Opus 5.5)로 끝까지 진행합니다. max effort를 지원하지 않는 모델이라 high로 낮췄습니다.",
    });
  });

  it("쉬는 중엔 effort를 낮춘 때만, 모델이 같으면 없음", () => {
    expect(modelChangeNotice(before, after, false, models)).toEqual({
      title: "모델: Sonnet 5",
      description: "max effort를 지원하지 않는 모델이라 high로 낮췄습니다.",
    });
    const high = { ...before, effort: "high" as const };
    expect(modelChangeNotice(high, withModel(high, models, "sonnet"), false, models)).toBeNull();
    expect(modelChangeNotice(before, before, true, models)).toBeNull();
  });
});

describe("effortOptionsOf (목업 07-10)", () => {
  it("지원 단계는 뜻, 지원하지 않는 단계는 비활성 + 모델 이름으로 이유", () => {
    const options = effortOptionsOf(["low", "medium", "high"], "Sonnet 5");
    expect(options.map((option) => [option.value, option.disabled])).toEqual([
      ["low", false],
      ["medium", false],
      ["high", false],
      ["xhigh", true],
      ["max", true],
    ]);
    expect(options[0]?.description).toBe("빠른 응답, 간단한 수정");
    expect(options[4]?.description).toBe("Sonnet 5에서는 지원하지 않습니다");
  });
});

describe("대화 중 effort", () => {
  const base = { model: "opus", effort: "high" as const, thinking: true, permissionMode: "default" as const };
  it("바뀐 effort만 CLI에 보냄 (모델을 바꿔 낮아진 것도, effort 없는 모델은 보내지 않음)", () => {
    expect(effortChangeOf(base, { ...base, effort: "low" })).toBe("low");
    expect(effortChangeOf(base, { ...base, model: "sonnet" })).toBeNull();
    expect(effortChangeOf(base, { ...base, model: "sonnet", effort: "medium" })).toBe("medium");
    expect(effortChangeOf(base, { ...base, model: "haiku", effort: null })).toBeNull();
  });
});

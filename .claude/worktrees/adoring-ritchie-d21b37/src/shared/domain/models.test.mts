import { describe, expect, it } from "vitest";
import {
  FALLBACK_MODELS,
  clampEffort,
  findModelOption,
  lighterModelOf,
  modelDisplayName,
  parseModelId,
  supportedEfforts,
  toModelOptions,
  visibleModels,
} from "./models.mts";

// M0-S4 supportedModels() 실제 응답 일부
const SDK_MODELS = [
  {
    value: "default",
    resolvedModel: "claude-opus-5[1m]",
    displayName: "Default (recommended)",
    description: "Opus 5 with 1M context",
    supportsEffort: true,
    supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
    supportsAdaptiveThinking: true,
    supportsFastMode: true,
  },
  {
    value: "sonnet",
    resolvedModel: "claude-sonnet-5",
    displayName: "Sonnet",
    description: "Sonnet 5",
    supportedEffortLevels: ["low", "medium", "high"],
    supportsAdaptiveThinking: true,
  },
  { value: "haiku", resolvedModel: "claude-haiku-4-5-20251001", displayName: "Haiku", description: "Haiku 4.5" },
];

describe("toModelOptions", () => {
  it("SDK 모델 정보 → 선택지 (effort·adaptive thinking·fast mode)", () => {
    const options = toModelOptions(SDK_MODELS);
    expect(
      options.map((option) => [option.value, option.efforts.length, option.adaptiveThinking, option.fastMode]),
    ).toEqual([
      ["default", 5, true, true],
      ["sonnet", 3, true, false],
      ["haiku", 0, false, false],
    ]);
  });

  it("알 수 없는 effort 값은 버림", () => {
    const [option] = toModelOptions([
      { value: "x", displayName: "X", description: "", supportedEffortLevels: ["high", "turbo"] },
    ]);
    expect(option?.efforts).toEqual(["high"]);
  });
});

describe("supportedEfforts · clampEffort", () => {
  const options = toModelOptions(SDK_MODELS);

  it("resolvedModel로도 찾고, 모르는 모델은 전체 허용", () => {
    expect(supportedEfforts(options, "claude-sonnet-5")).toEqual(["low", "medium", "high"]);
    expect(supportedEfforts(options, "unknown")).toHaveLength(5);
  });

  it.each([
    ["sonnet", "max", "high"],
    ["sonnet", "medium", "medium"],
    ["default", "xhigh", "xhigh"],
    ["haiku", "high", null],
  ] as const)("%s + %s → %s", (model, effort, expected) => {
    expect(clampEffort(options, model, effort)).toBe(expected);
  });

  it("기본 목록: haiku는 effort 없음", () => {
    expect(clampEffort(FALLBACK_MODELS, "haiku", "low")).toBeNull();
    expect(clampEffort(FALLBACK_MODELS, "opus", "max")).toBe("max");
  });
});

describe("parseModelId", () => {
  it.each([
    ["claude-opus-5-5", { family: "Opus", version: "5.5", context1m: false }],
    ["claude-opus-5[1m]", { family: "Opus", version: "5", context1m: true }],
    ["claude-fable-5-1[1m]", { family: "Fable", version: "5.1", context1m: true }],
    ["claude-sonnet-5", { family: "Sonnet", version: "5", context1m: false }],
    ["claude-haiku-4-5-20251001", { family: "Haiku", version: "4.5", context1m: false }],
  ])("%s → 계열·버전", (id, expected) => {
    expect(parseModelId(id)).toEqual(expected);
  });

  it("별칭·알 수 없는 형식은 null", () => {
    expect([parseModelId("opus"), parseModelId("opus[1m]"), parseModelId("gpt-5")]).toEqual([null, null, null]);
  });
});

describe("모델 버전 표시", () => {
  it("resolvedModel로 표시 이름·최신 여부 파생, 실패하면 SDK 이름", () => {
    const options = toModelOptions([
      ...SDK_MODELS,
      { value: "claude-opus-4-8", displayName: "Opus 4.8", description: "" },
      { value: "custom", displayName: "Custom", description: "" },
    ]);
    expect(options.map((option) => [modelDisplayName(option), option.isLatest, option.context1m])).toEqual([
      ["Opus 5", true, true],
      ["Sonnet 5", true, false],
      ["Haiku 4.5", true, false],
      ["Opus 4.8", false, false],
      ["Custom", false, false],
    ]);
  });
});

describe("findModelOption", () => {
  // 2026-09-29 실제 계정 supportedModels() 응답 (메시지 없는 확인 쿼리)
  const REAL = toModelOptions([
    {
      value: "default",
      displayName: "Default (recommended)",
      description: "Opus 5 with 1M context",
      resolvedModel: "claude-opus-5[1m]",
    },
    {
      value: "opus[1m]",
      displayName: "Opus (1M context)",
      description: "Opus 5 with 1M context",
      resolvedModel: "claude-opus-5[1m]",
    },
    {
      value: "claude-fable-5-1[1m]",
      displayName: "Fable",
      description: "Fable 5.1",
      resolvedModel: "claude-fable-5-1",
    },
    { value: "sonnet", displayName: "Sonnet", description: "Sonnet 5", resolvedModel: "claude-sonnet-5" },
    { value: "haiku", displayName: "Haiku", description: "Haiku 4.5", resolvedModel: "claude-haiku-4-5-20251001" },
  ]);
  const shown = (model: string): string | null => {
    const option = findModelOption(REAL, model);
    return option ? `${option.value} → ${modelDisplayName(option)}` : null;
  };

  it("값·해석된 ID 그대로 일치", () => {
    expect([shown("sonnet"), shown("claude-haiku-4-5-20251001"), shown("default")]).toEqual([
      "sonnet → Sonnet 5",
      "haiku → Haiku 4.5",
      "default → Opus 5",
    ]);
  });

  it("계열 별칭 opus는 목록에 없어도 Opus 계열 항목 (default 제외)", () => {
    expect(shown("opus")).toBe("opus[1m] → Opus 5");
    expect(shown("fable")).toBe("claude-fable-5-1[1m] → Fable 5.1");
  });

  it("모르는 값은 없음", () => {
    expect(shown("gpt-5")).toBeNull();
  });
});

describe("visibleModels (모델 메뉴에 보일 선택지)", () => {
  const options = toModelOptions(SDK_MODELS);
  const values = (hidden: readonly string[], keep?: string): readonly string[] =>
    visibleModels(options, hidden, keep).map((option) => option.value);

  it("숨긴 모델을 빼고 순서는 그대로", () => {
    expect(values([])).toEqual(["default", "sonnet", "haiku"]);
    expect(values(["sonnet"])).toEqual(["default", "haiku"]);
  });

  it("현재 선택한 모델은 숨겼어도 남김", () => {
    expect(values(["sonnet", "haiku"], "sonnet")).toEqual(["default", "sonnet"]);
  });

  it("전부 숨기면 전체 목록 (빈 메뉴 방지)", () => {
    expect(values(["default", "sonnet", "haiku"])).toEqual(["default", "sonnet", "haiku"]);
  });

  it("목록에 없는 숨김 값은 무시", () => {
    expect(values(["claude-old-1"])).toEqual(["default", "sonnet", "haiku"]);
  });
});

describe("lighterModelOf (목업 11-06)", () => {
  const options = toModelOptions(SDK_MODELS);

  it("Opus(기본값 포함)면 Sonnet을 권함", () => {
    expect(lighterModelOf(options, "default")?.value).toBe("sonnet");
    expect(lighterModelOf(FALLBACK_MODELS, "opus")?.value).toBe("sonnet");
  });

  it("이미 Sonnet·Haiku면 권하지 않음", () => {
    expect(lighterModelOf(options, "sonnet")).toBeNull();
    expect(lighterModelOf(options, "haiku")).toBeNull();
  });
});

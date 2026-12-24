import { describe, expect, it } from "vitest";
import { defaultConfig } from "#shared/domain/config.mts";
import { FALLBACK_MODELS, type ModelOption, toModelOptions } from "#shared/domain/models.mts";
import {
  DEFAULT_PERMISSION_MODES,
  defaultsEffortOf,
  effortLoweredNote,
  linesToList,
  listError,
  INHERIT_OUTPUT_STYLE,
  modelSelectOptions,
  toggleHiddenModel,
  outputStyleOptions,
  updateResultText,
  validateSetting,
  validateRepoSetting,
  branchToAdd,
  commandToAdd,
  isSettingsHash,
  sectionOf,
  sectionsOf,
  settingsTargetOf,
  SETTINGS_SECTIONS,
} from "./settings-model.mts";
import { DEFAULT_REPO_SETTINGS, RepoSettingsSchema } from "#shared/domain/workspace.mts";

const config = defaultConfig();

describe("validateSetting (설정 스키마 검증 실패 → 필드 오류)", () => {
  it("기본값은 모두 통과", () => {
    expect(validateSetting("defaults", config.defaults)).toBeNull();
    expect(validateSetting("commitMessage", config.commitMessage)).toBeNull();
    expect(validateSetting("usage", config.usage)).toBeNull();
    expect(validateSetting("appearance", config.appearance)).toBeNull();
  });

  it("전체 허용은 기본 권한 모드로 지정할 수 없음", () => {
    expect(validateSetting("defaults", { ...config.defaults, permissionMode: "bypassPermissions" })).toEqual({
      "defaults.permissionMode": "전체 허용은 기본값으로 지정할 수 없습니다. 대화마다 확인을 거쳐 켜세요.",
    });
    expect(DEFAULT_PERMISSION_MODES).not.toContain("bypassPermissions");
  });

  it("Gitea 도메인 형식 (포트 허용), 잘못된 줄의 경로", () => {
    expect(validateSetting("gitea", { domains: ["git.acme.io", "code.corp:3000"], ignored: [] })).toBeNull();
    expect(validateSetting("gitea", { domains: ["git.acme.io", "https://x.io/path"], ignored: [] })).toEqual({
      "gitea.domains.1": expect.stringContaining("도메인 형식이 아닙니다"),
    });
  });

  it("사용량 기준 범위", () => {
    expect(validateSetting("usage", { thresholds: [80, 120], notify: "auto", suggestSwitch: true })).toEqual({
      "usage.thresholds.1": "1~100 사이로 입력하세요.",
    });
    expect(validateSetting("usage", { thresholds: [], notify: "auto", suggestSwitch: true })).toEqual({
      "usage.thresholds": "기준을 하나 이상 두세요.",
    });
  });
});

describe("validateRepoSetting (저장소 설정, 목업 12-15·12-16)", () => {
  it("기본값은 모두 통과", () => {
    expect(validateRepoSetting("commit", DEFAULT_REPO_SETTINGS.commit)).toBeNull();
    expect(validateRepoSetting("reviewSkills", DEFAULT_REPO_SETTINGS.reviewSkills)).toBeNull();
    expect(validateRepoSetting("branchPrefix", DEFAULT_REPO_SETTINGS.branchPrefix)).toBeNull();
    expect(validateRepoSetting("setupScript", null)).toBeNull();
  });

  it("규칙이 비면 오류", () => {
    expect(validateRepoSetting("commit", { rules: "   ", coAuthor: false, defaultAction: "commit" })).toEqual({
      "commit.rules": "규칙을 비울 수 없습니다. 예: [타입] 한국어 제목",
    });
  });

  it("보호 브랜치 이름 (* 는 패턴, 목업 12-13)", () => {
    expect(validateRepoSetting("protectedBranches", ["release~1"])).toEqual({
      "protectedBranches.0": expect.stringContaining("브랜치 이름"),
    });
    expect(validateRepoSetting("protectedBranches", ["release/*"])).toBeNull();
  });

  it("리뷰 스킬은 하나 이상, 브랜치 접두어에 공백 없음", () => {
    expect(validateRepoSetting("reviewSkills", [])).toEqual({ reviewSkills: "스킬을 하나 이상 두세요." });
    expect(validateRepoSetting("branchPrefix", "my prefix/")).toEqual({
      branchPrefix: expect.stringContaining("공백"),
    });
  });
});

describe("검사 명령 (RepoSettings.checkCommands)", () => {
  it("기본값은 빈 목록", () => {
    expect(RepoSettingsSchema.parse({}).checkCommands).toEqual([]);
  });

  it("옛 저장값 autoRunMissingEvidence가 있어도 파싱되고 키는 버려짐", () => {
    const parsed = RepoSettingsSchema.parse({ autoRunMissingEvidence: false });
    expect("autoRunMissingEvidence" in parsed).toBe(false);
    expect(parsed.checkCommands).toEqual([]);
  });

  it("검증: 10개·500자 초과는 거부", () => {
    expect(validateRepoSetting("checkCommands", ["npm test"])).toBeNull();
    expect(
      validateRepoSetting(
        "checkCommands",
        Array.from({ length: 11 }, () => "npm test"),
      ),
    ).not.toBeNull();
    expect(validateRepoSetting("checkCommands", ["x".repeat(501)])).not.toBeNull();
  });
});

describe("commandToAdd (검사 명령 추가 가드)", () => {
  it("정상 입력은 다듬어서 통과", () => {
    expect(commandToAdd("  npm test ", [])).toEqual({ name: "npm test", error: null });
    expect(commandToAdd("   ", [])).toEqual({ name: null, error: null });
  });

  it("10개째가 차면 거부하고 이유를 줌", () => {
    const ten = Array.from({ length: 10 }, (_, index) => `cmd ${index}`);
    expect(commandToAdd("npm test", ten)).toEqual({ name: null, error: "검사 명령은 10개까지예요" });
  });

  it("500자 초과·중복은 거부", () => {
    expect(commandToAdd("x".repeat(501), [])).toEqual({ name: null, error: "명령은 500자까지예요" });
    expect(commandToAdd("x".repeat(500), []).name).not.toBeNull();
    expect(commandToAdd("npm test", ["npm test"]).error).toBe("이미 있는 명령이에요");
  });
});

describe("linesToList · listError", () => {
  it("빈 줄·공백 제거", () => {
    expect(linesToList(" a \n\n b\n")).toEqual(["a", "b"]);
  });

  it("줄 번호가 붙은 첫 오류", () => {
    expect(listError({ "gitea.domains.1": "형식 오류" }, "gitea.domains")).toBe("2번째 줄: 형식 오류");
    expect(listError({ "usage.thresholds": "하나 이상" }, "usage.thresholds")).toBe("하나 이상");
    expect(listError(null, "gitea.domains")).toBeUndefined();
  });
});

describe("modelSelectOptions (설정 창 모델 선택지)", () => {
  const known: readonly ModelOption[] = toModelOptions([
    { value: "opus", displayName: "Opus", description: "", resolvedModel: "claude-opus-5-5" },
    { value: "opus[1m]", displayName: "Opus 1M", description: "", resolvedModel: "claude-opus-5-5[1m]" },
    { value: "haiku", displayName: "Haiku", description: "", resolvedModel: "claude-haiku-4-5" },
  ]);

  it("메인 창이 받은 SDK 목록을 계열·버전 이름으로", () => {
    expect(modelSelectOptions(known, "opus")).toEqual([
      { value: "opus", label: "Opus 5.5" },
      { value: "opus[1m]", label: "Opus 5.5 · 1M" },
      { value: "haiku", label: "Haiku 4.5" },
    ]);
  });

  it("받은 목록이 없으면 기본 별칭 목록", () => {
    expect(modelSelectOptions([], "opus").map((option) => option.value)).toEqual(
      FALLBACK_MODELS.map((option) => option.value),
    );
  });

  it("저장된 값이 목록에 없으면 그대로 맨 끝에 보여줌 (선택이 사라지지 않게)", () => {
    expect(modelSelectOptions(known, "claude-sonnet-4-6").at(-1)).toEqual({
      value: "claude-sonnet-4-6",
      label: "claude-sonnet-4-6",
    });
  });
});

describe("toggleHiddenModel (모델 표시 스위치)", () => {
  const known: readonly ModelOption[] = toModelOptions([
    { value: "opus", displayName: "Opus", description: "" },
    { value: "sonnet", displayName: "Sonnet", description: "" },
    { value: "haiku", displayName: "Haiku", description: "" },
  ]);

  it("끄면 숨김에 추가, 켜면 제거 (목록 순서)", () => {
    expect(toggleHiddenModel(known, ["haiku"], "opus", false)).toEqual(["opus", "haiku"]);
    expect(toggleHiddenModel(known, ["opus", "haiku"], "opus", true)).toEqual(["haiku"]);
  });

  it("목록에서 사라진 모델의 숨김 값은 정리", () => {
    expect(toggleHiddenModel(known, ["claude-old-1"], "sonnet", false)).toEqual(["sonnet"]);
  });
});

describe("updateResultText (claude 업데이트 결과 문구)", () => {
  const info = { path: "/u/claude", compatible: true, source: "auto" as const, loggedIn: true, subscriptionType: null };

  it("버전이 오르면 전후 버전과 다음 대화부터 적용된다는 안내", () => {
    expect(updateResultText({ status: "updated", before: "2.1.285", info: { ...info, version: "2.1.290" } })).toBe(
      "2.1.285 → 2.1.290로 업데이트했습니다. 다음 대화부터 새 모델 목록을 씁니다.",
    );
  });

  it("이미 최신이면 그렇게 알림", () => {
    expect(updateResultText({ status: "upToDate", before: "2.1.285", info: { ...info, version: "2.1.285" } })).toBe(
      "이미 최신 버전입니다 (2.1.285).",
    );
  });
});

describe("outputStyleOptions", () => {
  it("따름 + 받은 목록, 목록이 없으면 기본 제공 3종", () => {
    expect(outputStyleOptions(["default", "my-style"], null).map((option) => option.value)).toEqual([
      INHERIT_OUTPUT_STYLE,
      "default",
      "my-style",
    ]);
    expect(outputStyleOptions([], null).map((option) => option.value)).toEqual([
      INHERIT_OUTPUT_STYLE,
      "default",
      "Explanatory",
      "Learning",
    ]);
  });

  it("저장된 값이 목록에 없으면 끝에 추가", () => {
    expect(outputStyleOptions(["default"], "removed").at(-1)).toEqual({ value: "removed", label: "removed" });
  });

  it("출력 스타일 검증: null(따름) 통과, 빈 문자열은 오류", () => {
    expect(validateSetting("outputStyle", null)).toBeNull();
    expect(validateSetting("outputStyle", "")).toEqual({ outputStyle: "출력 스타일을 고르세요." });
  });

  it("시스템 프롬프트 검증: 빈 문자열 통과, 한도 초과는 오류", () => {
    expect(validateSetting("systemPrompt", "")).toBeNull();
    expect(validateSetting("systemPrompt", "a".repeat(6001))).toEqual({ systemPrompt: "6000자까지 쓸 수 있습니다." });
  });
});

describe("branchToAdd (목업 12-12)", () => {
  it("공백은 다듬어 추가, 빈 입력은 무시", () => {
    expect(branchToAdd("  develop ", [])).toEqual({ name: "develop", error: null });
    expect(branchToAdd("   ", [])).toEqual({ name: null, error: null });
  });

  it("기본 보호·이미 추가한 이름은 이미 보호 중, 잘못된 이름은 이유", () => {
    expect(branchToAdd("main", [])).toEqual({ name: null, error: "이미 보호 중입니다." });
    expect(branchToAdd("release", ["release"])).toEqual({ name: null, error: "이미 보호 중입니다." });
    expect(branchToAdd("feat~1", []).error).toMatch(/쓸 수 없습니다/);
  });

  // 목업 12-13: release/* 같은 패턴, 패턴에 이미 들어가는 이름은 이유와 함께 막음
  it("패턴은 추가, 패턴이 덮는 이름은 이미 그 패턴으로 보호 중", () => {
    expect(branchToAdd("release/*", [])).toEqual({ name: "release/*", error: null });
    expect(branchToAdd("release/1.0", ["release/*"])).toEqual({
      name: null,
      error: "이미 ‘release/*’로 보호 중입니다.",
    });
    expect(branchToAdd("release/1.0/x", ["release/*"]).name).toBe("release/1.0/x");
  });
});

describe("설정 바로가기 주소", () => {
  it("#settings와 #settings/항목만 설정 창", () => {
    expect(isSettingsHash("#settings")).toBe(true);
    expect(isSettingsHash("#settings/commit")).toBe(true);
    expect(isSettingsHash("#settingsx")).toBe(false);
    expect(isSettingsHash("")).toBe(false);
  });

  it("주소·이벤트의 항목 이름 → 항목, 모르면 없음", () => {
    expect(sectionOf("#settings/commit")).toBe("commit");
    expect(sectionOf("git")).toBe("git");
    expect(sectionOf("#settings")).toBeNull();
    expect(sectionOf("nope")).toBeNull();
  });

  it("항목은 한 범위에만 있고, 범위마다 항목이 있음 (목업 12-E)", () => {
    expect(new Set(SETTINGS_SECTIONS.map((item) => item.id)).size).toBe(SETTINGS_SECTIONS.length);
    expect(sectionsOf("global").map((item) => item.id)).toContain("gitGlobal");
    expect(sectionsOf("repo").map((item) => item.id)).toEqual(["commit", "git", "workspaceCreate"]);
    expect(sectionsOf("workspace").map((item) => item.id)).toEqual(["workspace", "workspaceState"]);
  });

  it('항목이 범위를 정하고, 범위만 오면 그 첫 항목 (바로가기 openSettings("commit") → 저장소)', () => {
    expect(settingsTargetOf("#settings/commit")).toEqual({ scope: "repo", section: "commit" });
    // 합친 항목의 예전 이름은 전역 Git으로
    expect(settingsTargetOf("gitea")).toEqual({ scope: "global", section: "gitGlobal" });
    expect(settingsTargetOf("#settings/commitModel")).toEqual({ scope: "global", section: "gitGlobal" });
    expect(settingsTargetOf("#settings/@workspace")).toEqual({ scope: "workspace", section: "workspace" });
    expect(settingsTargetOf("#settings/@global")).toEqual({ scope: "global", section: "general" });
    expect(settingsTargetOf(undefined, "repo")).toEqual({ scope: "repo", section: "commit" });
    expect(settingsTargetOf("#settings")).toBeNull();
    expect(settingsTargetOf("#settings/@nope")).toBeNull();
  });
});

describe("defaultsEffortOf (목업 12-04 새 대화 기본값 effort)", () => {
  // max를 지원하지 않는 Sonnet (실제 계정 목록처럼)
  const known: readonly ModelOption[] = [
    ...FALLBACK_MODELS.filter((option) => option.value !== "sonnet"),
    {
      ...(FALLBACK_MODELS.find((option) => option.value === "sonnet") as ModelOption),
      efforts: ["low", "medium", "high"],
    },
  ];
  it("지원하지 않는 단계는 비활성, 범위 밖 저장값은 가장 가까운 하위 단계로 보임", () => {
    const view = defaultsEffortOf(known, "sonnet", "max");
    expect(view.value).toBe("high");
    expect(view.options.filter((option) => option.disabled).map((option) => option.value)).toEqual(["xhigh", "max"]);
    expect(view.unsupported).toBe(false);
  });
  it("effort를 쓰지 않는 모델은 모두 비활성, 목록을 모르면 기본 별칭 기준", () => {
    expect(defaultsEffortOf(known, "haiku", "high").unsupported).toBe(true);
    expect(defaultsEffortOf([], "opus", "max")).toMatchObject({ value: "max", unsupported: false });
  });
  it("낮췄을 때만 안내 (조사 대신 화살표)", () => {
    expect(effortLoweredNote("max", "high")).toBe("새 모델이 지원하지 않는 단계라 낮췄습니다 (max → high).");
    expect(effortLoweredNote("high", "high")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { migrateVersioned } from "./migrate.mts";
import { AppConfigSchema, AppSettingsSchema, CONFIG_MIGRATIONS, CONFIG_VERSION, defaultConfig } from "./config.mts";

describe("AppConfigSchema", () => {
  it("겹친 대화 폭·높이: 기본값, 범위 밖이면 기본값으로", () => {
    expect(AppSettingsSchema.parse({}).view).toMatchObject({ overlayChatWidth: 440, overlayChatHeight: 0.45 });
    expect(AppSettingsSchema.parse({ view: { overlayChatWidth: 9999 } }).view.overlayChatWidth).toBe(440);
    expect(AppSettingsSchema.parse({ view: { overlayChatHeight: 0.9, gitTree: true } }).view).toMatchObject({
      overlayChatHeight: 0.45,
      gitTree: true,
    });
  });

  it("빈 객체에서 기본값을 채운다", () => {
    const config = defaultConfig();
    expect(config.appearance).toEqual({ theme: "system", material: "standard", useSystemAccent: false, zoom: 1 });
    expect(config.defaults).toEqual({ model: "opus", effort: "high", thinking: true, permissionMode: "default" });
    expect(config.usage.thresholds).toEqual([80, 95]);
    expect(config.commitMessage.model).toBe("haiku");
  });

  it("프로젝트 항목의 빠진 필드를 기본값으로 채운다", () => {
    const config = AppConfigSchema.parse({ projects: { "/p": { trusted: true } } });
    expect(config.projects["/p"]).toEqual({
      trusted: true,
      trustHash: null,
      trustedAt: null,
      trustKeys: null,
      layout: null,
      lastChat: null,
    });
  });

  it("알 수 없는 effort는 거부한다", () => {
    expect(AppConfigSchema.safeParse({ defaults: { effort: "turbo" } }).success).toBe(false);
  });
});

describe("CONFIG_MIGRATIONS 1 → 2 (저장소 설정 분리, 목업 12-E)", () => {
  const migrate = (raw: unknown) => AppConfigSchema.parse(migrateVersioned(raw, CONFIG_VERSION, CONFIG_MIGRATIONS));

  it("커밋 규칙·Co-Authored-By·보호 브랜치·리뷰 스킬을 씨앗으로 옮기고 전역에서 뺀다", () => {
    const config = migrate({
      version: 1,
      commitMessage: { model: "sonnet", rules: "feat: 영어", coAuthor: true, defaultAction: "commitPush" },
      git: { protectedBranches: ["develop"] },
      review: { skills: ["my-review"] },
    });
    expect(config.version).toBe(2);
    expect(config.commitMessage).toEqual({ model: "sonnet" });
    expect(config.legacyRepoSeed).toEqual({
      commit: { rules: "feat: 영어", coAuthor: true, defaultAction: "commitPush" },
      protectedBranches: ["develop"],
      reviewSkills: ["my-review"],
    });
    expect("git" in config).toBe(false);
  });

  it("옛 값이 없으면 빈 씨앗, 새로 만든 설정은 씨앗 없음", () => {
    expect(migrate({ version: 1 }).legacyRepoSeed).toEqual({ commit: {} });
    expect(defaultConfig().legacyRepoSeed).toBeNull();
  });
});

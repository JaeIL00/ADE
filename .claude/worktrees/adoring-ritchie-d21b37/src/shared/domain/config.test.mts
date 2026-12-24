import { describe, expect, it } from "vitest";
import { AppConfigSchema, defaultConfig } from "./config.mts";

describe("AppConfigSchema", () => {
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

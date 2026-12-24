import { describe, expect, it } from "vitest";
import { type AppearanceInputs, applyAppearance, resolveAppearance } from "./appearance.mts";

const base: AppearanceInputs = {
  settings: { theme: "system", material: "standard", useSystemAccent: false, zoom: 1 },
  systemDark: false,
  contrastMore: false,
  reducedTransparency: false,
  focused: true,
  fullScreen: false,
  accent: null,
};

describe("resolveAppearance", () => {
  it("시스템 테마는 prefers-color-scheme을 따른다", () => {
    expect(resolveAppearance(base).attributes["data-theme"]).toBe("light");
    expect(resolveAppearance({ ...base, systemDark: true }).attributes["data-theme"]).toBe("dark");
  });

  it("명시 테마는 시스템 값보다 우선한다", () => {
    const settings = { ...base.settings, theme: "light" as const };
    expect(resolveAppearance({ ...base, settings, systemDark: true }).attributes["data-theme"]).toBe("light");
  });

  it("투명도 줄이기가 켜지면 머티리얼은 tinted로 강제", () => {
    const settings = { ...base.settings, material: "clear" as const };
    expect(resolveAppearance({ ...base, settings, reducedTransparency: true }).attributes["data-material"]).toBe(
      "tinted",
    );
  });

  it("대비 증가와 창 비활성은 속성으로, 꺼져 있으면 속성 제거(null)", () => {
    expect(resolveAppearance(base).attributes).toMatchObject({ "data-contrast": null, "data-window-focus": "focus" });
    expect(resolveAppearance({ ...base, contrastMore: true, focused: false }).attributes).toMatchObject({
      "data-contrast": "more",
      "data-window-focus": "blur",
    });
  });

  it("강조 색은 값이 있을 때만 --accent로", () => {
    expect(resolveAppearance(base).accent).toBeNull();
    expect(resolveAppearance({ ...base, accent: "#ff0000" }).accent).toBe("#ff0000");
  });

  it("전체 화면이면 data-fullscreen (타이틀 바가 신호등 자리를 비우지 않음)", () => {
    expect(resolveAppearance(base).attributes["data-fullscreen"]).toBeNull();
    expect(resolveAppearance({ ...base, fullScreen: true }).attributes["data-fullscreen"]).toBe("");
  });
});

describe("applyAppearance", () => {
  it("시스템 강조 색은 원래 값(*-active)에 — --accent를 직접 덮으면 창 비활성 회색 규칙을 이김 (06-12)", () => {
    const set: string[] = [];
    const root = {
      setAttribute: () => undefined,
      removeAttribute: () => undefined,
      style: { setProperty: (name: string) => set.push(name), removeProperty: () => undefined },
    } as unknown as HTMLElement;
    applyAppearance(root, resolveAppearance({ ...base, accent: "#ff0000" }));
    expect(set).toEqual(["--accent-active", "--accent-fill-active", "--accent-fill-hover-active"]);
  });
});

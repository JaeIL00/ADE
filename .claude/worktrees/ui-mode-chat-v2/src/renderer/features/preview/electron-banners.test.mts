import { describe, expect, it } from "vitest";
import { bannerOf, shouldToast } from "./electron-banners.mts";

const web = { kind: "web", port: 5173, path: "/" } as const;
const app = { kind: "electron", port: 9339, pageId: null } as const;

describe("bannerOf", () => {
  it("대상 없음 → 웹·Electron 배너", () =>
    expect(bannerOf({ target: null, electronSeen: false, stage: null })).toBe("noTarget"));
  it("웹 대상 + Electron 흔적 → 안내", () => {
    expect(bannerOf({ target: web, electronSeen: true, stage: null })).toBe("electronHint");
    expect(bannerOf({ target: web, electronSeen: false, stage: null })).toBeNull();
  });
  it("Electron 대상은 재연결 단계대로 (quiet는 머리 표시라 배너 없음)", () =>
    expect(
      ([null, "quiet", "restarting", "gone"] as const).map((stage) =>
        bannerOf({ target: app, electronSeen: true, stage }),
      ),
    ).toEqual([null, null, "restarting", "gone"]));
});

describe("shouldToast", () => {
  it("세션마다 한 번", () => {
    expect(shouldToast(new Set(), "s1")).toBe(true);
    expect(shouldToast(new Set(["s1"]), "s1")).toBe(false);
  });
});

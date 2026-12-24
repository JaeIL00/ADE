import { describe, expect, it } from "vitest";
import { isLaunchable } from "./open-default.mts";

describe("isLaunchable", () => {
  it("문서·데이터는 기본 앱으로 열 수 있음", () => {
    expect(isLaunchable("manual.pdf", 0o644, false)).toBe(false);
    expect(isLaunchable("app.wasm", 0o644, false)).toBe(false);
  });

  it("실행 비트·실행 형식·바로가기·폴더(앱 번들)는 거부", () => {
    expect(isLaunchable("server", 0o755, false)).toBe(true);
    expect(isLaunchable("setup.COMMAND", 0o644, false)).toBe(true);
    expect(isLaunchable("link.fileloc", 0o644, false)).toBe(true);
    expect(isLaunchable("Tool.app", 0o755, true)).toBe(true);
  });
});

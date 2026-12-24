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

  it("구성 프로파일·디스크 이미지·네트워크 위치·Java 웹 실행도 거부 (설치·마운트·연결을 띄움)", () => {
    ["corp.mobileconfig", "dev.provisionprofile", "tool.dmg", "app.jnlp", "share.afploc", "srv.ftploc"].forEach(
      (name) => expect(isLaunchable(name, 0o644, false)).toBe(true),
    );
  });
});

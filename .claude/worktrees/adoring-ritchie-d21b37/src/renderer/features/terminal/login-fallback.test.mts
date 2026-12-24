import { describe, expect, it } from "vitest";
import { loginFallbackMessageOf, loginFilesOf } from "./login-fallback.mts";

const PATH = "/usr/bin:/bin";

describe("loginFallbackMessageOf", () => {
  it("실패: 종료 코드와 셸이 읽는 파일, 다음 행동", () => {
    expect(loginFallbackMessageOf("zsh", { reason: "exit", code: 1, path: PATH, timeoutMs: 5_000 })).toEqual({
      cause: "로그인 초기화가 실패해(exit 1) 기본 PATH로 시작했습니다.",
      action: "~/.zprofile·~/.zshrc의 오류를 확인한 뒤 다시 시작하세요.",
      note: "이 터미널은 설정 파일 없이 기본 PATH(/usr/bin:/bin)로 실행 중입니다. 별칭·nvm 같은 설정이 없어 Claude의 Bash 결과와 다를 수 있습니다.",
    });
  });

  it("시간 초과: 기다린 초", () => {
    const message = loginFallbackMessageOf("bash", { reason: "timeout", code: null, path: PATH, timeoutMs: 5_000 });
    expect(message.cause).toBe("로그인 초기화가 5초 안에 끝나지 않아 기본 PATH로 시작했습니다.");
    expect(message.action).toBe("~/.bash_profile에서 오래 걸리는 명령을 확인한 뒤 다시 시작하세요.");
  });

  it("종료 코드가 없으면 코드 없이", () => {
    expect(loginFallbackMessageOf("zsh", { reason: "exit", code: null, path: PATH, timeoutMs: 5_000 }).cause).toBe(
      "로그인 초기화가 실패해 기본 PATH로 시작했습니다.",
    );
  });
});

describe("loginFilesOf", () => {
  it("모르는 셸은 ~/.profile", () => {
    expect(loginFilesOf("fish")).toBe("~/.config/fish/config.fish");
    expect(loginFilesOf("dash")).toBe("~/.profile");
  });
});

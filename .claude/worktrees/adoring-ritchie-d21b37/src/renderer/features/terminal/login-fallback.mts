import type { LoginFallback } from "../../stores/terminal.mts";

// 셸이 로그인할 때 읽는 파일 (어느 줄이 실패했는지는 알 수 없어 셸이 읽는 파일을 함께 안내)
const LOGIN_FILES: Readonly<Record<string, string>> = {
  zsh: "~/.zprofile·~/.zshrc",
  bash: "~/.bash_profile",
  fish: "~/.config/fish/config.fish",
};

export const loginFilesOf = (shell: string): string => LOGIN_FILES[shell] ?? "~/.profile";

// 툴팁: 이 셸에서 달라지는 것
const noteOf = (path: string): string =>
  `이 터미널은 설정 파일 없이 기본 PATH(${path})로 실행 중입니다. 별칭·nvm 같은 설정이 없어 Claude의 Bash 결과와 다를 수 있습니다.`;

export type LoginFallbackMessage = {
  // 원인 (무엇이 일어났고 지금 어떤 셸인지)
  readonly cause: string;
  // 다음 행동
  readonly action: string;
  // 툴팁 안내
  readonly note: string;
};

/**
 * 로그인 환경 경고 배너 문장 (목업 09-09 ②)
 * @param shell - 탭의 셸 이름 (zsh·bash …)
 * @param fallback - Host가 알린 폴백 이유
 */
export const loginFallbackMessageOf = (shell: string, fallback: LoginFallback): LoginFallbackMessage => {
  const files = loginFilesOf(shell);
  const seconds = Math.round(fallback.timeoutMs / 1000);
  return fallback.reason === "timeout"
    ? {
        cause: `로그인 초기화가 ${seconds}초 안에 끝나지 않아 기본 PATH로 시작했습니다.`,
        action: `${files}에서 오래 걸리는 명령을 확인한 뒤 다시 시작하세요.`,
        note: noteOf(fallback.path),
      }
    : {
        cause: `로그인 초기화가 실패해${fallback.code === null ? "" : `(exit ${fallback.code})`} 기본 PATH로 시작했습니다.`,
        action: `${files}의 오류를 확인한 뒤 다시 시작하세요.`,
        note: noteOf(fallback.path),
      };
};

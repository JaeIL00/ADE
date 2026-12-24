import { type CliInfo, MIN_CLI_VERSION } from "#shared/domain/cli.mts";

export type PreflightState = "checking" | "ok" | "missing" | "incompatible" | "loggedOut";

/**
 * 사전 점검 결과 (M2-13, ST-01·02)
 * 로그인 상태를 확인하지 못한 경우(null)는 막지 않음 (대화 시작 시 미로그인이면 오류 턴으로 안내, M0-S13)
 */
export const preflightState = (info: CliInfo | null): PreflightState =>
  info === null
    ? "checking"
    : info.path === null || info.version === null
      ? "missing"
      : !info.compatible
        ? "incompatible"
        : info.loggedIn === false
          ? "loggedOut"
          : "ok";

// "터미널 열기"로 앱 안 터미널에 입력해 둘 명령 (실행은 사용자가 ⏎로, null이면 열기만)
// 설치는 방법이 여럿이라(npm·설치 스크립트·Homebrew) 명령을 정해 두지 않음
export const PREFLIGHT_COMMAND: Readonly<Record<Exclude<PreflightState, "checking" | "ok">, string | null>> = {
  missing: null,
  incompatible: "claude update",
  loggedOut: "claude",
};

/**
 * 대화를 쓸 수 없을 때 입력창 안내 (왜 막혔는지 + 무엇을 하면 되는지)
 * "연결 중…"만 쓰면 미로그인처럼 기다려도 풀리지 않는 상태가 기다리면 되는 것처럼 보였음
 * @param connected - Agent Host 연결 여부
 */
export const composerBlockedText = (connected: boolean, state: PreflightState): string =>
  !connected
    ? "Claude 연결 중…"
    : state === "checking"
      ? "Claude Code 확인 중…"
      : state === "missing"
        ? "Claude Code를 설치하면 대화할 수 있습니다"
        : state === "incompatible"
          ? "Claude Code를 업데이트하면 대화할 수 있습니다"
          : state === "loggedOut"
            ? "Claude Code에 로그인하면 대화할 수 있습니다"
            : "";

// 화면 문구: 원인 + 다음 행동 (앱은 인증 정보를 다루지 않음)
export const PREFLIGHT_COPY: Readonly<
  Record<Exclude<PreflightState, "checking" | "ok">, { readonly title: string; readonly body: string }>
> = {
  missing: {
    title: "Claude Code를 찾지 못했습니다",
    body: "터미널에서 Claude Code를 설치한 뒤 다시 확인하세요. 다른 곳에 설치했다면 경로를 직접 지정하세요.",
  },
  incompatible: {
    title: "Claude Code 업데이트가 필요합니다",
    body: `이 앱은 Claude Code ${MIN_CLI_VERSION} 이상에서 동작합니다. 업데이트를 누르거나 터미널에서 claude update를 실행하세요.`,
  },
  loggedOut: {
    title: "Claude Code에 로그인되어 있지 않습니다",
    body: "터미널에서 claude를 실행해 /login으로 로그인한 뒤 다시 확인하세요. 앱은 인증 정보를 직접 다루지 않습니다.",
  },
};

// 창으로 돌아올 때 다시 확인할 상태: 사용자가 터미널에서 고칠 수 있는 문제일 때만 (확인 중·정상은 그대로)
export const shouldRecheckOnFocus = (state: PreflightState): boolean => state !== "ok" && state !== "checking";

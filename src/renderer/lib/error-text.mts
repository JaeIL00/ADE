import type { IpcError, IpcErrorCode } from "#shared/ipc/rpc.mts";

// 오류 코드 → 다음 행동 (DS 16 "오류 문구에 다음 행동", ARCH 5.2 "UI 문구는 코드에 매핑")
const NEXT_STEP: Partial<Record<IpcErrorCode, string>> = {
  HOST_UNAVAILABLE: "상태 바에서 다시 시작한 뒤 다시 시도하세요.",
  TIMEOUT: "잠시 뒤 다시 시도하세요.",
  FILE_NOT_FOUND: "파일이 옮겨지거나 지워졌는지 확인하세요.",
  FILE_CHANGED_EXTERNALLY: "다른 곳에서 바뀐 내용을 다시 불러온 뒤 시도하세요.",
  FILE_EXISTS: "다른 이름을 쓰세요.",
  PATH_OUTSIDE_WORKSPACE: "프로젝트 폴더 안의 파일만 다룰 수 있습니다.",
  PROJECT_NOT_TRUSTED: "먼저 프로젝트를 신뢰하세요.",
  NO_WORKSPACE: "프로젝트를 연 뒤 다시 시도하세요.",
  GIT_NOT_FOUND: "Git을 설치한 뒤 다시 시도하세요.",
  GIT_AUTH_FAILED: "터미널에서 git 자격 증명을 확인한 뒤 다시 시도하세요.",
  GIT_PUSH_REJECTED: "먼저 풀로 원격 변경을 받은 뒤 다시 푸시하세요.",
  CLI_NOT_FOUND: "Claude Code를 설치한 뒤 다시 확인하세요.",
};

// 원인을 모르는 실패: 다시 해 보고, 계속되면 로그 (도움말 메뉴)
const FALLBACK = "다시 시도하고, 계속되면 도움말 › 로그 폴더 열기로 로그를 확인하세요.";

// 원인 문구가 이미 할 일을 말하면 덧붙이지 않음 ("…확인한 뒤 다시 푸시하세요.")
const alreadyGuides = (message: string): boolean => /(하세요|주세요)[.!]?\s*$/.test(message.trim());

const sentence = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`);

/**
 * 실패 문구: 무엇이 안 됐는지 + 원인 + 다음 행동
 * @param action - 예: "메시지를 보내지 못했습니다."
 * @param error - 경계 오류 (코드로 다음 행동을 고름)
 */
export const failureMessage = (action: string, error: IpcError): string => {
  const cause = error.message.trim();
  const next = alreadyGuides(cause) ? "" : (NEXT_STEP[error.code] ?? FALLBACK);
  return [action, cause ? sentence(cause) : "", next].filter((part) => part !== "").join(" ");
};

/**
 * 알림 문장 → 토스트 제목·설명 (목업 11-05, MH): 첫 문장이 제목(마침표 없이 — 앱의 다른 토스트 제목과 같게), 나머지는 설명
 * "…하지 못했습니다. 원인"과 "…하지 못했습니다: 원인" 둘 다 — 제목이 늘 "오류"·"사용량"이면 훑어서는 무슨 일인지 몰랐음
 */
export const noticeParts = (message: string): { readonly title: string; readonly description: string | null } => {
  const split = /^(.+?다)[.:]\s+([\s\S]+)$/.exec(message.trim());
  return split?.[1] && split[2]
    ? { title: split[1], description: split[2] }
    : { title: message.trim().replace(/\.$/, ""), description: null };
};

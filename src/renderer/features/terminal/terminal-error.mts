import type { IpcError } from "#shared/ipc/rpc.mts";

// 셸 시작 실패 안내: 원인 한 문장 + 할 일 한 문장 (목업 09 TerminalError)
export type TerminalErrorCopy = { readonly cause: string; readonly action: string };

/**
 * 실패 → 안내 문구 (기술 오류 원문은 "자세히"에)
 * @param cwd - 터미널을 열려던 폴더
 */
export const terminalErrorCopy = (error: IpcError, cwd: string): TerminalErrorCopy =>
  error.code === "FILE_NOT_FOUND"
    ? {
        // 전체 경로는 끊을 곳 없는 긴 낱말이라 좁은 패널을 넘침 → 폴더 이름만, 경로는 "자세히"에
        cause: `작업 폴더 ‘${cwd.split("/").filter(Boolean).at(-1) ?? cwd}’를 찾을 수 없습니다.`,
        action: "폴더가 옮겨졌거나 지워졌는지 확인한 뒤 다시 시도하세요.",
      }
    : error.code === "HOST_UNAVAILABLE" || error.code === "TIMEOUT"
      ? {
          cause: "터미널 프로세스가 응답하지 않습니다.",
          action: "잠시 뒤 다시 시도하세요. 계속되면 앱을 다시 시작하세요.",
        }
      : {
          cause: "셸을 시작하는 중에 오류가 났습니다.",
          action: "다시 시도하세요. 계속되면 아래 자세히의 내용을 확인하세요.",
        };

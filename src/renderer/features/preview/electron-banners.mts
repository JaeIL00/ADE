import type { PreviewTarget } from "#shared/domain/preview.mts";

// 안내 명령 (R0: electron-vite는 추가 스위치 없이 이 인자로 포트가 열림)
export const ELECTRON_RUN_COMMAND = "npm run dev -- --remoteDebuggingPort 9339";

// 배너 ⓘ 보안 안내 (설계 5.6)
export const DEBUG_PORT_NOTE =
  "디버깅 포트는 개발할 때만 여세요 — 같은 컴퓨터의 다른 프로그램도 이 포트로 앱을 조종할 수 있어요";

export type ReconnectStage = "quiet" | "restarting" | "gone";

// 프리뷰 위 배너 (설계 4.3): quiet는 머리 칩 옆 표시라 배너 없음
export const bannerOf = (input: {
  readonly target: PreviewTarget | null;
  readonly electronSeen: boolean;
  readonly stage: ReconnectStage | null;
}): "noTarget" | "electronHint" | "restarting" | "gone" | null =>
  input.target === null
    ? "noTarget"
    : input.target.kind === "web"
      ? input.electronSeen
        ? "electronHint"
        : null
      : input.stage === "restarting" || input.stage === "gone"
        ? input.stage
        : null;

// 연결(세션)마다 처음 한 번만 알림
export const shouldToast = (shown: ReadonlySet<string>, sessionId: string): boolean => !shown.has(sessionId);

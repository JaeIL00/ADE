// 같은 종류의 알림을 다시 띄우기 전 최소 간격 (오류가 반복돼도 대화상자가 쌓이지 않게)
const NOTIFY_INTERVAL_MS = 60_000;

// 오류 값 → 로그 문자열 (Error는 스택 포함)
export const describeError = (error: unknown): string =>
  error instanceof Error
    ? (error.stack ?? `${error.name}: ${error.message}`)
    : typeof error === "string"
      ? error
      : JSON.stringify(error);

type ErrorEvents = {
  readonly on: (event: "uncaughtException" | "unhandledRejection", listener: (error: unknown) => void) => unknown;
};

type ProcessErrorDeps = {
  // 보통 process (테스트는 EventEmitter)
  readonly target: ErrorEvents;
  readonly log: (level: "error", message: string) => void;
  // 사용자 알림 (로그 위치 안내)
  readonly notify: (message: string) => void;
  readonly now?: () => number;
};

/**
 * Main 프로세스 전역 오류 처리: 기록하고 앱은 계속 실행 (Electron 기본 대화상자 대신)
 * 잡히지 않은 예외만 사용자에게 알리고, Promise 거부는 기록만
 */
export const installProcessErrorHandlers = ({ target, log, notify, now = Date.now }: ProcessErrorDeps): void => {
  const state = { lastNotified: -Infinity };
  target.on("uncaughtException", (error) => {
    const message = describeError(error);
    log("error", `잡히지 않은 예외: ${message}`);
    const due = now() - state.lastNotified > NOTIFY_INTERVAL_MS;
    due && notify(message.split("\n")[0] ?? message);
    due && (state.lastNotified = now());
  });
  target.on("unhandledRejection", (reason) => log("error", `처리되지 않은 Promise 거부: ${describeError(reason)}`));
};

// 크기 변화가 멈춘 뒤 알리기까지의 대기
const RESIZE_SETTLE_MS = 80;

type Size = { readonly cols: number; readonly rows: number };

export type ResizeNotifier = {
  readonly notify: (cols: number, rows: number) => void;
  readonly dispose: () => void;
};

/**
 * 터미널 크기 알림 묶기: 변화가 멈춘 뒤 마지막 크기로 한 번, 행·열이 그대로면 보내지 않음
 * (셸은 알림마다 SIGWINCH를 받아 화면을 다시 그림)
 * @param send - 실제 알림 (pty.resize)
 */
export const createResizeNotifier = (
  send: (cols: number, rows: number) => void,
  settleMs: number = RESIZE_SETTLE_MS,
): ResizeNotifier => {
  const state: { timer: ReturnType<typeof setTimeout> | undefined; pending: Size | null; sent: Size | null } = {
    timer: undefined,
    pending: null,
    sent: null,
  };
  const flush = (): void => {
    const size = state.pending;
    const changed = size !== null && (size.cols !== state.sent?.cols || size.rows !== state.sent.rows);
    state.pending = null;
    state.sent = changed ? size : state.sent;
    changed && send(size.cols, size.rows);
  };
  return {
    notify: (cols, rows) => {
      state.pending = { cols, rows };
      clearTimeout(state.timer);
      state.timer = setTimeout(flush, settleMs);
    },
    dispose: () => clearTimeout(state.timer),
  };
};

// 뒤에 있는 작업 공간 경량화 (설계 8.2): 파일 감시 멈춤 · Git 상태 30초 주기 · TS 서버 2분 뒤 종료

export type BackgroundDeps = {
  readonly pauseWatcher: () => Promise<void>;
  readonly resumeWatcher: () => Promise<void>;
  // 감시를 멈춘 동안 놓친 변경: 다시 보이면 전체 다시 확인, 뒤에서는 Git 상태만 주기적으로
  readonly rescan: () => void;
  readonly gitTick: () => void;
  readonly stopTs: () => Promise<void>;
  readonly startTs: () => Promise<void>;
  readonly gitPollMs?: number;
  readonly tsStopMs?: number;
};

export const BACKGROUND_GIT_POLL_MS = 30_000;
export const BACKGROUND_TS_STOP_MS = 120_000;

/**
 * 보이는지에 따라 감시·TS 서버를 줄였다 되돌림 (Main이 들어가기 때 visibility 제어 메시지로 알림)
 */
export const createBackgroundMode = ({
  pauseWatcher,
  resumeWatcher,
  rescan,
  gitTick,
  stopTs,
  startTs,
  gitPollMs = BACKGROUND_GIT_POLL_MS,
  tsStopMs = BACKGROUND_TS_STOP_MS,
}: BackgroundDeps) => {
  // visible: 마지막으로 요청받은 값, applied: 실제로 적용을 마친 값 (적용은 차례대로, chain)
  const state: {
    visible: boolean;
    applied: boolean;
    chain: Promise<void>;
    poll: ReturnType<typeof setInterval> | null;
    tsTimer: ReturnType<typeof setTimeout> | null;
    tsStopped: boolean;
  } = { visible: true, applied: true, chain: Promise.resolve(), poll: null, tsTimer: null, tsStopped: false };

  const clearTimers = (): void => {
    state.poll && clearInterval(state.poll);
    state.tsTimer && clearTimeout(state.tsTimer);
    state.poll = null;
    state.tsTimer = null;
  };

  // 감시를 멈추는 사이 다시 보이라는 요청이 왔으면 뒤 타이머를 걸지 않음 (곧 show가 이어서 실행)
  const startTimers = (): void => {
    state.poll = setInterval(gitTick, gitPollMs);
    state.tsTimer = setTimeout(() => {
      state.tsTimer = null;
      state.tsStopped = true;
      void stopTs();
    }, tsStopMs);
  };

  const hide = async (): Promise<void> => {
    await pauseWatcher();
    !state.visible && startTimers();
  };

  const show = async (): Promise<void> => {
    await resumeWatcher();
    rescan();
    const restart = state.tsStopped;
    state.tsStopped = false;
    restart && (await startTs());
  };

  return {
    setVisible: (visible: boolean): Promise<void> => {
      state.visible = visible;
      // 앞 요청(감시 멈춤·재개)이 끝난 뒤 적용: 빠른 왕복에서 순서가 뒤집히지 않게
      const apply = async (): Promise<void> => {
        const changed = visible !== state.applied;
        state.applied = visible;
        changed && clearTimers();
        changed && (visible ? await show() : await hide());
      };
      state.chain = state.chain.then(apply, apply);
      return state.chain;
    },
    visible: (): boolean => state.visible,
    dispose: clearTimers,
  };
};

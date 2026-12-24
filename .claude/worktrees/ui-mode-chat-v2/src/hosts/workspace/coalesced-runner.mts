export type CoalescedRunnerOptions = {
  // 실행 사이 최소 쉼
  readonly minGapMs: number;
  // 쉼 = 직전 실행 시간 × 배수 (느린 저장소일수록 덜 자주)
  readonly durationFactor: number;
};

export type CoalescedRunner<T> = {
  // 요청 이후 시작한 실행의 결과
  readonly request: () => Promise<T>;
};

type Batch<T> = {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason: unknown) => void;
};

const DEFAULT_OPTIONS: CoalescedRunnerOptions = { minGapMs: 300, durationFactor: 2 };

const createBatch = <T,>(): Batch<T> => {
  const holder: { resolve?: (value: T) => void; reject?: (reason: unknown) => void } = {};
  const promise = new Promise<T>((resolve, reject) => {
    holder.resolve = resolve;
    holder.reject = reject;
  });
  return { promise, resolve: holder.resolve as Batch<T>["resolve"], reject: holder.reject as Batch<T>["reject"] };
};

/**
 * 비싼 조회(git status 등)를 동시에 1개만, 쉼을 두고 실행 (이벤트 폭주 시 프로세스 폭증 방지)
 * 실행 중 들어온 요청은 모아서 다음 1회로 처리 → 진행 중 결과(요청 전 상태)를 돌려주지 않음
 * @param run - 실행할 작업
 * @returns 요청 함수
 */
export const createCoalescedRunner = <T,>(
  run: () => Promise<T>,
  options: Partial<CoalescedRunnerOptions> = {},
): CoalescedRunner<T> => {
  const { minGapMs, durationFactor } = { ...DEFAULT_OPTIONS, ...options };
  const state: {
    running: boolean;
    next: Batch<T> | null;
    // 시작 예약됨 (마이크로태스크 또는 타이머)
    armed: boolean;
    lastEnd: number;
    lastDuration: number;
  } = { running: false, next: null, armed: false, lastEnd: Number.NEGATIVE_INFINITY, lastDuration: 0 };

  // 대기 중인 요청 묶음을 한 번 실행
  const start = (): void => {
    const batch = state.next;
    state.armed = false;
    state.next = null;
    state.running = true;
    const startedAt = Date.now();
    const settle = (): void => {
      state.running = false;
      state.lastEnd = Date.now();
      state.lastDuration = state.lastEnd - startedAt;
      schedule();
    };
    // 동기 예외도 거부로 (executor 안에서 호출)
    void new Promise<T>((resolve) => resolve(run())).then(
      (value) => (settle(), batch?.resolve(value)),
      (reason: unknown) => (settle(), batch?.reject(reason)),
    );
  };

  // 실행 중이거나 이미 예약됐으면 끝날 때 다시 판단, 아니면 쉼이 지난 시점에 실행
  // 쉴 필요가 없어도 마이크로태스크 하나만큼 미뤄 같은 틱의 요청을 한 회차로 묶음
  const schedule = (): void => {
    const idle = state.next !== null && !state.running && !state.armed;
    const gap = Math.max(minGapMs, state.lastDuration * durationFactor);
    const delay = Math.max(0, state.lastEnd + gap - Date.now());
    idle && (state.armed = true);
    idle && (delay === 0 ? queueMicrotask(start) : setTimeout(start, delay));
  };

  return {
    request: () => {
      const batch = (state.next ??= createBatch<T>());
      schedule();
      return batch.promise;
    },
  };
};

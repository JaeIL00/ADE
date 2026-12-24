// 터미널 출력 묶음 전송 (M1-13): 초당 수천 번의 작은 쓰기를 16ms 단위로 합쳐 포트 부하를 줄임
export type Batcher = {
  readonly push: (key: string, data: string) => void;
  // 남은 출력 즉시 전송 (종료 직전)
  readonly flush: (key: string) => void;
  readonly dispose: () => void;
};

/**
 * 키(터미널)별 출력 묶음
 * @param intervalMs - 묶음 간격
 * @param send - 묶은 출력 전송
 */
export const createBatcher = (intervalMs: number, send: (key: string, data: string) => void): Batcher => {
  const pending = new Map<string, string>();
  const timer: { value: ReturnType<typeof setTimeout> | undefined } = { value: undefined };

  const flushAll = (): void => {
    timer.value = undefined;
    const entries = [...pending];
    pending.clear();
    entries.forEach(([key, data]) => send(key, data));
  };

  return {
    push: (key, data) => {
      pending.set(key, (pending.get(key) ?? "") + data);
      timer.value ??= setTimeout(flushAll, intervalMs);
    },
    flush: (key) => {
      const data = pending.get(key);
      pending.delete(key);
      data && send(key, data);
    },
    dispose: () => {
      clearTimeout(timer.value);
      pending.clear();
    },
  };
};

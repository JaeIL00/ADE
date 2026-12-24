// 동시 응답 한도 (설계 8.1): 넘치면 "차례 대기", 앞의 응답이 끝나면 순서대로 시작

export type TurnQueue = {
  // 기다리는 작업 공간 (먼저 온 순)
  readonly waiting: readonly string[];
  // 차례를 받았지만 아직 응답이 시작되지 않은 작업 공간 → 받은 시각
  readonly reserved: Readonly<Record<string, number>>;
};

export const EMPTY_QUEUE: TurnQueue = { waiting: [], reserved: {} };

// 받은 차례를 쓰지 않으면 이 시간 뒤 자리를 돌려받음
export const RESERVATION_MS = 30_000;

// 지금 쓰는 자리: 응답 중 + 받았지만 아직 시작 안 함 (오래된 예약은 버림)
const usedSlots = (queue: TurnQueue, running: ReadonlySet<string>, now: number, except: string | null): number =>
  new Set([
    ...[...running].filter((id) => id !== except),
    ...Object.entries(queue.reserved)
      .filter(([id, at]) => id !== except && now - at < RESERVATION_MS && !running.has(id))
      .map(([id]) => id),
  ]).size;

export type TurnRequest = { readonly queue: TurnQueue; readonly granted: boolean; readonly position: number | null };

/**
 * 응답 시작 요청
 * @param running - 응답 중인 작업 공간
 * @param force - [지금 시작]: 한도를 무시
 */
export const requestTurn = (
  queue: TurnQueue,
  id: string,
  running: ReadonlySet<string>,
  limit: number,
  now: number,
  force = false,
): TurnRequest => {
  const free = force || usedSlots(queue, running, now, id) < limit;
  const waiting = queue.waiting.filter((item) => item !== id);
  return free
    ? { queue: { waiting, reserved: { ...queue.reserved, [id]: now } }, granted: true, position: null }
    : {
        queue: { ...queue, waiting: [...waiting, id] },
        granted: false,
        position: waiting.length + 1,
      };
};

/**
 * 응답이 끝나거나 시작됨 → 예약 정리 후 빈자리만큼 다음 차례
 * @returns 새로 차례를 받은 작업 공간
 */
export const drainQueue = (
  queue: TurnQueue,
  running: ReadonlySet<string>,
  limit: number,
  now: number,
): { readonly queue: TurnQueue; readonly granted: readonly string[] } => {
  const reserved = Object.fromEntries(
    Object.entries(queue.reserved).filter(([id, at]) => !running.has(id) && now - at < RESERVATION_MS),
  );
  const cleaned: TurnQueue = { ...queue, reserved };
  const free = Math.max(0, limit - usedSlots(cleaned, running, now, null));
  const granted = cleaned.waiting.slice(0, free);
  return {
    queue: {
      waiting: cleaned.waiting.slice(granted.length),
      reserved: { ...reserved, ...Object.fromEntries(granted.map((id) => [id, now])) },
    },
    granted,
  };
};

// 기다리는 순번 (1부터, 없으면 null)
export const positionOf = (queue: TurnQueue, id: string): number | null => {
  const index = queue.waiting.indexOf(id);
  return index < 0 ? null : index + 1;
};

// 기다리기 취소 (보낼 메시지를 지움)
export const leaveQueue = (queue: TurnQueue, id: string): TurnQueue => ({
  ...queue,
  waiting: queue.waiting.filter((item) => item !== id),
});

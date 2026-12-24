import type { AgentEvent } from "#shared/domain/agent.mts";

type Delta = Extract<AgentEvent, { type: "text.delta" | "thinking.delta" }>;

const isDelta = (event: AgentEvent): event is Delta => event.type === "text.delta" || event.type === "thinking.delta";

// 이어 붙일 묶음: 첫 조각, 글자 조각들, 마지막으로 받은 시각
type Group = { readonly head: Delta; readonly parts: string[]; at: number | undefined };

const sameBlock = (head: Delta, delta: Delta): boolean =>
  head.type === delta.type && head.blockId === delta.blockId && head.turnId === delta.turnId;

const atOf = (delta: Delta): number | undefined => ("at" in delta ? delta.at : undefined);

/**
 * 연속한 같은 블록 조각을 하나로 (지역 가변 누적, ADR 0002: 묶음 수와 관계없이 선형)
 * 합친 조각의 시각은 마지막으로 받은 시각 (thinking 끝 시각이 늦어지지 않게)
 */
const merged = (deltas: readonly Delta[]): readonly Delta[] =>
  deltas
    .reduce<Group[]>((groups, delta) => {
      const last = groups.at(-1);
      const group = last && sameBlock(last.head, delta) ? last : undefined;
      group && group.parts.push(delta.text);
      group && (group.at = atOf(delta) ?? group.at);
      group || groups.push({ head: delta, parts: [delta.text], at: atOf(delta) });
      return groups;
    }, [])
    .map(({ head, parts, at }) => ({ ...head, text: parts.join(""), ...(at === undefined ? {} : { at }) }));

type FrameSchedulerDeps = {
  readonly requestFrame: (callback: () => void) => number;
  readonly cancelFrame: (id: number) => void;
  readonly setTimer: (callback: () => void, ms: number) => number;
  readonly clearTimer: (id: number) => void;
  readonly timeoutMs?: number;
};

// 창이 가려지면 rAF가 멈추므로 대신 내보낼 시간 (가려진 창의 타이머는 브라우저가 더 늦출 수 있음)
const HIDDEN_FLUSH_MS = 100;

/**
 * 다음 프레임 또는 제한 시간 중 먼저 오는 쪽에 한 번 실행
 * 창이 가려져 프레임이 멈춰도 조각이 무한정 쌓이지 않게
 */
export const createFrameScheduler =
  ({ requestFrame, cancelFrame, setTimer, clearTimer, timeoutMs = HIDDEN_FLUSH_MS }: FrameSchedulerDeps) =>
  (callback: () => void): void => {
    const ids = { frame: 0, timer: 0 };
    ids.frame = requestFrame(() => (clearTimer(ids.timer), callback()));
    ids.timer = setTimer(() => (cancelFrame(ids.frame), callback()), timeoutMs);
  };

const nextFrame = createFrameScheduler({
  requestFrame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (id) => cancelAnimationFrame(id),
  setTimer: (callback, ms) => window.setTimeout(callback, ms),
  clearTimer: (id) => window.clearTimeout(id),
});

/**
 * 스트림 조각 묶기 (ARCH 13): 같은 블록의 연속 delta를 프레임당 한 번 합쳐 반영
 * delta가 아닌 이벤트는 쌓인 조각을 먼저 내보낸 뒤 바로 전달해 순서를 지킴
 * @param schedule - 다음 프레임 예약 (테스트는 수동 호출)
 */
export const createDeltaBatcher = (
  deliver: (events: readonly AgentEvent[]) => void,
  schedule: (callback: () => void) => void = nextFrame,
) => {
  const pending: { deltas: Delta[]; scheduled: boolean } = { deltas: [], scheduled: false };

  const flush = (): void => {
    const deltas = pending.deltas;
    pending.deltas = [];
    pending.scheduled = false;
    deltas.length > 0 && deliver(merged(deltas));
  };

  return {
    push: (event: AgentEvent): void => {
      const delta = isDelta(event);
      delta && pending.deltas.push(event);
      !delta && flush();
      !delta && deliver([event]);
      const needsSchedule = delta && !pending.scheduled;
      pending.scheduled = pending.scheduled || needsSchedule;
      needsSchedule && schedule(flush);
    },
    flush,
  };
};

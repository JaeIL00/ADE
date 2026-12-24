import type { AgentEvent } from "#shared/domain/agent.mts";

type Delta = Extract<AgentEvent, { type: "text.delta" | "thinking.delta" }>;

const isDelta = (event: AgentEvent): event is Delta => event.type === "text.delta" || event.type === "thinking.delta";

/**
 * 스트림 조각 묶기 (ARCH 13): 같은 블록의 연속 delta를 프레임당 한 번 합쳐 반영
 * delta가 아닌 이벤트는 쌓인 조각을 먼저 내보낸 뒤 바로 전달해 순서를 지킴
 * @param schedule - 다음 프레임 예약 (테스트는 수동 호출)
 */
export const createDeltaBatcher = (
  deliver: (events: readonly AgentEvent[]) => void,
  schedule: (callback: () => void) => void = (callback) => void requestAnimationFrame(callback),
) => {
  const pending: { deltas: Delta[]; scheduled: boolean } = { deltas: [], scheduled: false };

  // 연속한 같은 블록 조각을 하나로
  const merged = (deltas: readonly Delta[]): readonly Delta[] =>
    deltas.reduce<Delta[]>((acc, delta) => {
      const last = acc.at(-1);
      return last && last.type === delta.type && last.blockId === delta.blockId && last.turnId === delta.turnId
        ? // 합친 조각의 시각은 마지막 조각의 것 (thinking 끝 시각이 늦어지지 않게)
          [...acc.slice(0, -1), { ...last, text: last.text + delta.text, ...("at" in delta ? { at: delta.at } : {}) }]
        : [...acc, delta];
    }, []);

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

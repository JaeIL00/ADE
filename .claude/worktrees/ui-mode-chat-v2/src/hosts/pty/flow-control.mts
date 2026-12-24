// 확인받지 못한 출력(글자 수)이 이만큼 쌓이면 셸을 멈추고, 이 아래로 내려가면 다시 흐르게 함
export const FLOW_HIGH_CHARS = 100_000;
export const FLOW_LOW_CHARS = 10_000;
// 멈춘 채 확인이 오지 않으면 스스로 풀림 (화면이 닫히거나 다시 불러와져 확인이 영영 오지 않는 경우 대비)
const FLOW_STALL_MS = 3_000;

type FlowControlOptions = {
  readonly pause: () => void;
  readonly resume: () => void;
  readonly highChars?: number;
  readonly lowChars?: number;
  readonly stallMs?: number;
};

export type FlowControl = {
  // Renderer로 보낸 출력
  readonly sent: (chars: number) => void;
  // Renderer가 화면에 반영했다고 알린 출력
  readonly acked: (chars: number) => void;
  readonly dispose: () => void;
};

/**
 * 터미널 출력 흐름 제어: 화면이 처리하지 못한 출력이 쌓이면 셸 읽기를 멈춤
 * (멈추지 않으면 밀린 출력이 포트와 화면 버퍼에 쌓여 ⌃C가 늦게 듣고 메모리가 늘어남)
 */
export const createFlowControl = ({
  pause,
  resume,
  highChars = FLOW_HIGH_CHARS,
  lowChars = FLOW_LOW_CHARS,
  stallMs = FLOW_STALL_MS,
}: FlowControlOptions): FlowControl => {
  const state: { pending: number; paused: boolean; timer: ReturnType<typeof setTimeout> | undefined } = {
    pending: 0,
    paused: false,
    timer: undefined,
  };
  const release = (): void => {
    clearTimeout(state.timer);
    state.paused = false;
    resume();
  };
  // 확인이 끊기면 밀린 수를 비우고 다시 흐르게 함 (멈춘 채로 남지 않게)
  const armStall = (): void => {
    clearTimeout(state.timer);
    state.timer = setTimeout(() => {
      state.pending = 0;
      release();
    }, stallMs);
  };
  const hold = (): void => {
    state.paused = true;
    pause();
    armStall();
  };
  return {
    sent: (chars) => {
      state.pending += chars;
      !state.paused && state.pending > highChars && hold();
    },
    acked: (chars) => {
      state.pending = Math.max(0, state.pending - chars);
      const below = state.pending < lowChars;
      state.paused && (below ? release() : armStall());
    },
    dispose: () => clearTimeout(state.timer),
  };
};

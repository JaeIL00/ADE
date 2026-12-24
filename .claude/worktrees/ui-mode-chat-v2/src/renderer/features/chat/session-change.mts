import type { AgentEvent } from "#shared/domain/agent.mts";

/**
 * 세션이 바뀐 session.init만 통과 (session.init은 턴마다 옴)
 * @returns 이벤트가 새 세션의 시작이면 true
 */
export const createSessionChangeGate = (): ((event: AgentEvent) => boolean) => {
  const last: { sessionId: string | null } = { sessionId: null };
  return (event) => {
    const changed = event.type === "session.init" && event.sessionId !== last.sessionId;
    changed && (last.sessionId = event.sessionId);
    return changed;
  };
};

// 대화 연결 상태: started 시작함, resumeId 다음 시작 때 이어갈 대화
export type ChatSessionRef = { readonly started: boolean; readonly resumeId: string | null };

/**
 * Agent Host가 죽은 뒤 다음 메시지에서 어떻게 시작할지
 * 화면에는 앞 턴이 그대로 있으므로 새 대화가 아니라 같은 대화를 이어가야 함 (Claude가 앞 내용을 잊은 채 답하지 않게)
 * @param liveId - 죽기 전 대화 id (session.init으로 받은 것, 없으면 이전 resumeId 유지)
 */
export const afterHostCrash = (current: ChatSessionRef, liveId: string | null): ChatSessionRef => ({
  started: false,
  resumeId: liveId ?? current.resumeId,
});

/**
 * 세션 전환(새 대화·이어가기) 동안 보내기를 미루는 관문
 * 전환은 Host가 이전 세션을 정리하는 동안(최대 2초) 걸림: 그사이 보낸 메시지가 비운 옛 세션으로 가서 사라지지 않게
 * @returns run: 전환 작업 등록·실행, settled: 진행 중인 전환이 끝날 때까지 기다림 (실패해도 풀림)
 */
export const createSwitchGate = () => {
  const pending: { current: Promise<void> } = { current: Promise.resolve() };
  return {
    run: async (task: () => Promise<void>): Promise<void> => {
      const running = task();
      pending.current = running.catch(() => undefined);
      await running;
    },
    settled: (): Promise<void> => pending.current,
  };
};

/**
 * 작업을 앞 작업이 끝난 뒤 차례로 실행 (앞 작업이 실패해도 다음은 실행)
 * @returns 작업을 줄 세워 실행하는 함수
 */
export const createSerialRunner = () => {
  const tail: { current: Promise<unknown> } = { current: Promise.resolve() };
  return <T,>(task: () => Promise<T>): Promise<T> => {
    const run = tail.current.then(task);
    tail.current = run.catch(() => undefined);
    return run;
  };
};

// 대화를 바꾸기 전 확인할 지금 대화 상태
export type SwitchGuard = {
  readonly running: boolean;
  readonly pendingApprovals: number;
  readonly queued: number;
};

export type SwitchPrompt = { readonly title: string; readonly description: string; readonly confirm: string };

/**
 * 새 대화·다른 대화로 옮기기 전 확인 문구 (진행 중인 일을 조용히 멈추지 않게, HIG: 잃기 전에 경고)
 * 지금 대화 자체는 대화 목록에 남아 이어갈 수 있으므로 그 사실도 알림
 * @param target - new: 새 대화, resume: 지난 대화 열기
 * @returns 멈출 것이 없으면 null
 */
export const switchPromptOf = (guard: SwitchGuard, target: "new" | "resume"): SwitchPrompt | null => {
  const lost = [
    ...(guard.running ? ["진행 중인 응답이 중단되고"] : []),
    ...(guard.pendingApprovals > 0 ? [`승인을 기다리는 요청 ${guard.pendingApprovals}개가 취소되고`] : []),
    ...(guard.queued > 0 ? [`보내기를 기다리는 메시지 ${guard.queued}개가 사라집니다`] : []),
  ];
  const sentence = lost.join(", ").replace(/되고$/, "됩니다");
  return lost.length === 0
    ? null
    : {
        title: target === "new" ? "지금 대화를 멈추고 새 대화를 시작할까요?" : "지금 대화를 멈추고 다른 대화를 열까요?",
        description: `${sentence}. 지금 대화는 대화 목록에서 이어갈 수 있습니다.`,
        confirm: target === "new" ? "멈추고 새 대화" : "멈추고 열기",
      };
};

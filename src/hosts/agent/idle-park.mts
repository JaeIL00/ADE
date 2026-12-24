import type { AgentEvent } from "#shared/domain/agent.mts";
import type { AgentStatusSummary } from "#shared/domain/workspace-status.mts";

// 뒤에 있는 작업 공간이 이만큼 할 일 없이 지나면 claude CLI를 멈춤 (대기 중에도 프로세스당 약 250MB)
export const IDLE_PARK_MS = 600_000;

// 끝난 작업 상태 (task_updated patch)
const FINISHED_TASK = new Set(["completed", "failed", "killed", "stopped"]);

type IdleParkDeps = {
  // CLI를 멈춤 (세션 설정은 남겨 다음 보내기에서 같은 대화로 이어감)
  readonly park: () => unknown;
  readonly idleMs?: number;
};

/**
 * 유휴 CLI 정지 (설계 8.2): 보이지 않고, 응답·승인·질문 대기·실행 중인 백그라운드 작업·예약된 프롬프트가 없을 때만 타이머를 걺
 * 조건이 깨지면 타이머를 지우고, 다시 만족하면 처음부터 셈
 */
export const createIdlePark = ({ park, idleMs = IDLE_PARK_MS }: IdleParkDeps) => {
  const state: { visible: boolean; busy: boolean; crons: number; timer: ReturnType<typeof setTimeout> | null } = {
    visible: true,
    busy: false,
    crons: 0,
    timer: null,
  };
  const tasks = new Set<string>();
  const idle = (): boolean => !state.visible && !state.busy && state.crons === 0 && tasks.size === 0;
  const disarm = (): void => {
    state.timer && clearTimeout(state.timer);
    state.timer = null;
  };
  const fire = (): void => {
    state.timer = null;
    idle() && park();
  };
  // 입력이 바뀔 때마다 다시 판단
  const evaluate = (): void => {
    idle() && state.timer === null && (state.timer = setTimeout(fire, idleMs));
    idle() || disarm();
  };
  return {
    visibility: (visible: boolean): void => {
      state.visible = visible;
      evaluate();
    },
    status: (summary: AgentStatusSummary): void => {
      state.busy = summary.running || summary.pendingApprovals > 0 || summary.pendingQuestions > 0;
      evaluate();
    },
    // 백그라운드 작업 (개발 서버 등은 CLI의 자식이라 CLI를 닫으면 함께 끝남)
    event: (event: AgentEvent): void => {
      // 예약은 프로세스가 살아 있어야 실행됨
      event.type === "session.crons" && (state.crons = event.count);
      event.type === "task.start" && tasks.add(event.taskId);
      event.type === "task.done" && tasks.delete(event.taskId);
      event.type === "task.patch" &&
        event.status !== null &&
        FINISHED_TASK.has(event.status) &&
        tasks.delete(event.taskId);
      event.type === "tasks.update" && tasks.clear();
      event.type === "tasks.update" && event.tasks.forEach((task) => tasks.add(task.taskId));
      evaluate();
    },
    dispose: disarm,
  };
};

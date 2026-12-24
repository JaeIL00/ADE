import type { BackgroundTask, TaskUsage } from "./agent.mts";
import { devtoolsPortsIn } from "./dev-ports.mts";
import { formatTokens } from "./usage.mts";

// Bash 백그라운드 실행 결과 문장 → 작업 id·출력 파일 (CLI 문구, 영어 고정)
export const backgroundOutputOf = (text: string): { readonly taskId: string; readonly path: string } | null => {
  const found = /running in background with ID: (\S+?)\.? Output is being written to: (\S+)/.exec(text);
  return found?.[1] && found[2] ? { taskId: found[1], path: found[2].replace(/\.$/, "") } : null;
};

// 작업이 없을 때 안내 (작업 탭·대화 개요 공용): Claude가 스스로 백그라운드로 띄운 명령과 사용자가 옮긴 것 둘 다
export const JOBS_EMPTY = 'Claude가 백그라운드로 실행했거나 "백그라운드로"를 눌러 옮긴 작업이 여기에 표시됩니다.';

// 작업 상태 이름 (작업 탭·대화 개요 공용)
export const JOB_STATUS_LABEL: Readonly<Record<string, string>> = {
  running: "실행 중",
  completed: "완료",
  failed: "실패",
  stopped: "중지됨",
  killed: "중지됨",
};

// 작업 종류: Bash 명령 · 서브에이전트 · 그 밖 (워크플로·MCP 작업 등)
export type JobKind = "bash" | "agent" | "other";

// 백그라운드 작업 (M3-06, CH-14). status: running 또는 SDK task_notification 상태(completed·failed·stopped 등)
export type Job = {
  readonly taskId: string;
  readonly description: string;
  readonly type: string;
  readonly kind: JobKind;
  // 작업을 시작한 도구 호출 (대화의 도구 카드와 연결)
  readonly toolUseId: string | null;
  readonly subagentType: string | null;
  // 포그라운드 Bash는 턴이 기다리는 중이라 작업 목록에 보이지 않음 (백그라운드로 옮기면 보임, M0-S15). 서브에이전트는 늘 보임
  readonly backgrounded: boolean;
  readonly status: string;
  readonly startedAt: number;
  readonly endedAt: number | null;
  readonly outputFile: string | null;
  readonly summary: string | null;
  // 서브에이전트 진행 한 줄 요약 (agentProgressSummaries)
  readonly progress: string | null;
  readonly lastTool: string | null;
  readonly usage: TaskUsage | null;
};

// 출력 보기 최대 크기: 파일 끝 1MB만 (링 버퍼와 같은 효과)
export const JOB_OUTPUT_MAX_BYTES = 1024 * 1024;

// SDK task_type → 종류
export const jobKindOf = (type: string): JobKind =>
  type === "local_bash" ? "bash" : type === "local_agent" ? "agent" : "other";

const newJob = (taskId: string, description: string, type: string, at: number, backgrounded: boolean): Job => ({
  taskId,
  description,
  type,
  kind: jobKindOf(type),
  toolUseId: null,
  subagentType: null,
  backgrounded,
  status: "running",
  startedAt: at,
  endedAt: null,
  outputFile: null,
  summary: null,
  progress: null,
  lastTool: null,
  usage: null,
});

// 한 작업만 바꿈 (없으면 그대로)
const patchJob = (jobs: readonly Job[], taskId: string, patch: (job: Job) => Job): readonly Job[] =>
  jobs.map((job) => (job.taskId === taskId ? patch(job) : job));

// 목록 변경(background_tasks_changed): 새 작업 추가, 목록에 든 작업은 백그라운드로 표시. 빠진 작업은 완료 알림을 기다림
export const applyTasksUpdate = (
  jobs: readonly Job[],
  tasks: readonly BackgroundTask[],
  at: number,
): readonly Job[] => {
  const live = new Set(tasks.map((task) => task.taskId));
  const known = new Set(jobs.map((job) => job.taskId));
  const added = tasks
    .filter((task) => !known.has(task.taskId))
    .map((task) => newJob(task.taskId, task.description, task.type, at, true));
  return [...jobs.map((job) => (live.has(job.taskId) ? { ...job, backgrounded: true } : job)), ...added];
};

// 작업 등록(task_started): 도구 호출·서브에이전트 종류 기록, 이미 있으면 합침
export const applyTaskStart = (
  jobs: readonly Job[],
  start: {
    readonly taskId: string;
    readonly toolUseId: string | null;
    readonly description: string;
    readonly taskType: string;
    readonly subagentType: string | null;
    readonly backgrounded: boolean;
    readonly at: number;
  },
): readonly Job[] => {
  const merge = (job: Job): Job => ({
    ...job,
    toolUseId: start.toolUseId ?? job.toolUseId,
    subagentType: start.subagentType ?? job.subagentType,
    type: start.taskType || job.type,
    kind: jobKindOf(start.taskType || job.type),
    backgrounded: job.backgrounded || start.backgrounded,
  });
  return jobs.some((job) => job.taskId === start.taskId)
    ? patchJob(jobs, start.taskId, merge)
    : [...jobs, merge(newJob(start.taskId, start.description, start.taskType, start.at, start.backgrounded))];
};

const ENDED = new Set(["completed", "failed", "killed", "stopped"]);

// 상태 변경(task_updated): 백그라운드로 옮겨짐·끝남. 끝난 시각은 완료 알림이 덮어씀
export const applyTaskPatch = (
  jobs: readonly Job[],
  patch: {
    readonly taskId: string;
    readonly status: string | null;
    readonly backgrounded: boolean | null;
    readonly at: number;
  },
): readonly Job[] =>
  patchJob(jobs, patch.taskId, (job) => ({
    ...job,
    ...(patch.backgrounded !== null ? { backgrounded: patch.backgrounded } : {}),
    ...(patch.status ? { status: patch.status === "pending" ? "running" : patch.status } : {}),
    ...(patch.status && ENDED.has(patch.status) && job.endedAt === null ? { endedAt: patch.at } : {}),
  }));

// 진행(task_progress): 요약이 없으면 이전 값 유지
export const applyTaskProgress = (
  jobs: readonly Job[],
  progress: {
    readonly taskId: string;
    readonly summary: string | null;
    readonly lastTool: string | null;
    readonly usage: TaskUsage | null;
  },
): readonly Job[] =>
  patchJob(jobs, progress.taskId, (job) => ({
    ...job,
    progress: progress.summary ?? job.progress,
    lastTool: progress.lastTool ?? job.lastTool,
    usage: progress.usage ?? job.usage,
  }));

// 완료 알림(task_notification): 상태·출력 파일·요약 기록 (목록에 없던 작업도 추가)
export const applyTaskDone = (
  jobs: readonly Job[],
  done: {
    readonly taskId: string;
    readonly status: string;
    readonly outputFile: string | null;
    readonly summary: string | null;
    readonly usage?: TaskUsage;
    readonly at: number;
  },
): readonly Job[] => {
  const finish = (job: Job): Job => ({
    ...job,
    status: done.status || "completed",
    endedAt: done.at,
    outputFile: done.outputFile,
    summary: done.summary,
    usage: done.usage ?? job.usage,
  });
  const exists = jobs.some((job) => job.taskId === done.taskId);
  return exists
    ? patchJob(jobs, done.taskId, finish)
    : [...jobs, finish(newJob(done.taskId, done.summary ?? done.taskId, "", done.at, true))];
};

// 작업 목록에 올리는 작업: 백그라운드 작업 + 서브에이전트 (포그라운드로 돌아도 오래 걸려 진행을 볼 곳이 필요)
const listed = (job: Job): boolean => job.backgrounded || job.kind === "agent";

// 턴이 끝남: 턴이 기다리던 포그라운드 명령은 끝났으므로 지움 (목록에 올린 작업만 남김)
export const dropForeground = (jobs: readonly Job[]): readonly Job[] => {
  const kept = jobs.filter(listed);
  return kept.length === jobs.length ? jobs : kept;
};

// 작업 목록에 보이는 작업
export const visibleJobs = (jobs: readonly Job[]): readonly Job[] => jobs.filter(listed);

export const runningJobs = (jobs: readonly Job[]): readonly Job[] =>
  jobs.filter((job) => listed(job) && job.status === "running");

// 끝난 작업을 작업 탭에 남기는 시간 (목업 14-08 "종료 항목은 30분 뒤 자동 정리")
export const FINISHED_JOB_TTL_MS = 30 * 60_000;

/**
 * 작업 탭 묶음 (목업 14-08): 실행 중 · 종료됨(끝난 지 30분 안), 각각 최근 것이 위
 * 섞여 있으면 끝난 작업이 쌓일수록 지금 도는 서버가 아래로 밀려 남
 */
export const jobGroupsOf = (
  jobs: readonly Job[],
  now: number,
): { readonly running: readonly Job[]; readonly finished: readonly Job[] } => {
  const newest = [...visibleJobs(jobs)].reverse();
  return {
    running: newest.filter((job) => job.status === "running"),
    finished: newest.filter((job) => job.status !== "running" && now - (job.endedAt ?? now) < FINISHED_JOB_TTL_MS),
  };
};

// [지우기]: 목록에 보이는 끝난 작업을 뺌 (실행 중·포그라운드 명령은 그대로)
export const clearFinishedJobs = (jobs: readonly Job[]): readonly Job[] => {
  const kept = jobs.filter((job) => !(listed(job) && job.status !== "running"));
  return kept.length === jobs.length ? jobs : kept;
};

// 실패 원인: CLI 요약("… failed with exit code 1")의 종료 코드 — 영어 요약 대신 사람이 읽는 말
const exitCodeOf = (summary: string | null): string | null => /exit code (\d+)/.exec(summary ?? "")?.[1] ?? null;

// 경과 시간 "12초", "3분 4초"
export const formatDuration = (ms: number): string => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return seconds < 60 ? `${seconds}초` : `${Math.floor(seconds / 60)}분 ${seconds % 60}초`;
};

/**
 * 작업 한 줄 정보 (작업 탭·대화 개요 공용): 서브에이전트 종류 · 상태 · 경과 · 토큰
 * 상태는 늘 글로 (점 색만으로는 상태를 알 수 없음). 명령은 늘 Claude가 시작하므로 종류를 쓰지 않음
 * @returns " · "로 이을 조각들
 */
export const jobMetaOf = (job: Job, now: number): readonly string[] => [
  ...(job.kind === "agent" ? [job.subagentType ?? "에이전트"] : []),
  JOB_STATUS_LABEL[job.status] ?? job.status,
  // 실패면 원인 (목업 14-08 "실패 + 원인 문구"): 점 색과 "실패"만으로는 왜인지 모름
  ...(job.status === "failed" && exitCodeOf(job.summary) !== null ? [`종료 코드 ${exitCodeOf(job.summary)}`] : []),
  formatDuration((job.endedAt ?? now) - job.startedAt),
  ...(job.kind === "agent" && job.usage ? [`${formatTokens(job.usage.totalTokens)} 토큰`] : []),
];

// 출력에서 로컬 서버 주소 (포트 링크)
export const localUrlOf = (text: string): string | null =>
  /https?:\/\/(?:localhost|127\.0\.0\.1):\d+\/?[^\s]*/.exec(text)?.[0] ?? null;

// 작업 출력의 Electron 디버깅 포트 (첫 매치, 설계 E3)
export const devtoolsPortOf = (text: string): number | null => devtoolsPortsIn(text)[0] ?? null;

// 서브에이전트 카드 머리 줄 통계 (목업 14-16): 걸린 시간 + 쓴 도구 수
export type SubagentStat = { readonly durationMs: number; readonly toolUses: number | null; readonly running: boolean };

/**
 * 작업 → 카드 통계: 사용자가 기다린 시간(시작~끝, 실행 중이면 지금까지) — 실행 중 흐르던 초와 끝난 뒤 값이 어긋나지 않게
 * @param now - 지금 (ms)
 */
export const subagentStatOf = (job: Job, now: number): SubagentStat => ({
  durationMs: (job.endedAt ?? now) - job.startedAt,
  toolUses: job.usage?.toolUses ?? null,
  running: job.endedAt === null,
});

// "도구 5회 · 18초" (도구 수를 모르면 시간만)
export const subagentStatText = (stat: SubagentStat): string =>
  [stat.toolUses !== null && stat.toolUses > 0 ? `도구 ${stat.toolUses}회` : null, formatDuration(stat.durationMs)]
    .filter(Boolean)
    .join(" · ");

/**
 * 턴이 끝날 때 서브에이전트 작업 통계를 카드 쪽에 남김 (포그라운드 작업은 턴 끝에 목록에서 빠지므로)
 * @returns 도구 id → 통계 (끝난 작업만 — 시간을 알 수 있음)
 */
export const finishedSubagentStats = (jobs: readonly Job[]): ReadonlyMap<string, SubagentStat> =>
  new Map(
    jobs.flatMap((job) =>
      job.kind === "agent" && job.toolUseId !== null && job.endedAt !== null
        ? [[job.toolUseId, subagentStatOf(job, job.endedAt)] as const]
        : [],
    ),
  );

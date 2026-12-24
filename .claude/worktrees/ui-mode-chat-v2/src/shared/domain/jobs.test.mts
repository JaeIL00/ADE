import { describe, expect, it } from "vitest";
import {
  applyTaskDone,
  applyTaskPatch,
  applyTaskProgress,
  applyTaskStart,
  applyTasksUpdate,
  clearFinishedJobs,
  devtoolsPortOf,
  dropForeground,
  FINISHED_JOB_TTL_MS,
  formatDuration,
  jobGroupsOf,
  jobMetaOf,
  localUrlOf,
  runningJobs,
  subagentStatOf,
  subagentStatText,
  type Job,
  visibleJobs,
} from "./jobs.mts";

const task = { taskId: "b1", description: "npm run dev", type: "local_bash" };

describe("작업 리듀서", () => {
  it("목록 변경은 새 작업만 추가, 빠져도 완료 알림 전까지 실행 중", () => {
    const started = applyTasksUpdate([], [task], 100);
    expect(started).toEqual([expect.objectContaining({ taskId: "b1", status: "running", startedAt: 100 })]);
    const same = applyTasksUpdate(started, [task], 200);
    expect(same[0]?.startedAt).toBe(100);
    expect(runningJobs(applyTasksUpdate(same, [], 300))).toHaveLength(1);
  });

  it("완료 알림: 상태·출력 파일·요약, 알려지지 않은 작업도 추가", () => {
    const jobs = applyTaskDone(applyTasksUpdate([], [task], 100), {
      taskId: "b1",
      status: "completed",
      outputFile: "/tmp/out",
      summary: "완료 (exit 0)",
      at: 900,
    });
    expect(jobs[0]).toMatchObject({ status: "completed", endedAt: 900, outputFile: "/tmp/out" });
    expect(runningJobs(jobs)).toEqual([]);
    expect(
      applyTaskDone([], { taskId: "x", status: "failed", outputFile: null, summary: null, at: 1 })[0],
    ).toMatchObject({ taskId: "x", status: "failed" });
  });
});

describe("포그라운드 → 백그라운드 (M0-S15)", () => {
  const start = {
    taskId: "a1",
    toolUseId: "toolu_1",
    description: "리뷰",
    taskType: "local_agent",
    subagentType: "Explore",
    backgrounded: false,
    at: 10,
  };

  const bashStart = { ...start, taskId: "c1", description: "npm test", taskType: "local_bash", subagentType: null };

  it("포그라운드 명령은 보이지 않다가 백그라운드로 옮기면 보임", () => {
    const foreground = applyTaskStart([], bashStart);
    expect(visibleJobs(foreground)).toEqual([]);
    const moved = applyTaskPatch(foreground, { taskId: "c1", status: null, backgrounded: true, at: 20 });
    expect(runningJobs(moved)).toHaveLength(1);
  });

  it("서브에이전트는 포그라운드여도 보이고 턴이 끝나도 남음", () => {
    const foreground = applyTaskStart([], start);
    expect(foreground[0]).toMatchObject({ kind: "agent", toolUseId: "toolu_1", subagentType: "Explore" });
    expect(runningJobs(foreground)).toHaveLength(1);
    expect(dropForeground(foreground)).toBe(foreground);
    // 목록 변경으로 먼저 알게 된 작업도 백그라운드
    expect(
      applyTasksUpdate(foreground, [{ taskId: "a1", description: "", type: "local_agent" }], 30)[0]?.backgrounded,
    ).toBe(true);
  });

  it("턴이 끝나면 남은 포그라운드 명령을 지움", () => {
    const jobs = applyTaskStart(applyTasksUpdate([], [task], 1), bashStart);
    expect(dropForeground(jobs).map((job) => job.taskId)).toEqual(["b1"]);
    const background = applyTasksUpdate([], [task], 1);
    expect(dropForeground(background)).toBe(background);
  });

  it("진행 요약·사용량, 상태 변경으로 끝난 시각", () => {
    const jobs = applyTaskProgress(applyTaskStart([], { ...start, backgrounded: true }), {
      taskId: "a1",
      summary: "파일 3개 읽는 중",
      lastTool: "Read",
      usage: { totalTokens: 1200, toolUses: 3, durationMs: 4000 },
    });
    expect(jobs[0]).toMatchObject({ progress: "파일 3개 읽는 중", lastTool: "Read" });
    expect(applyTaskProgress(jobs, { taskId: "a1", summary: null, lastTool: null, usage: null })[0]?.progress).toBe(
      "파일 3개 읽는 중",
    );
    expect(applyTaskPatch(jobs, { taskId: "a1", status: "completed", backgrounded: null, at: 99 })[0]).toMatchObject({
      status: "completed",
      endedAt: 99,
    });
  });
});

describe("표시 도우미", () => {
  it("경과 시간·로컬 주소", () => {
    expect([formatDuration(12_400), formatDuration(184_000)]).toEqual(["12초", "3분 4초"]);
    expect(localUrlOf("  ➜  Local:   http://localhost:5173/\n")).toBe("http://localhost:5173/");
    expect(localUrlOf("no url")).toBeNull();
    expect(devtoolsPortOf("x\nDevTools listening on ws://127.0.0.1:9339/devtools/browser/a\n")).toBe(9339);
    expect(devtoolsPortOf("  ➜  Local:   http://localhost:5173/")).toBeNull();
  });
});

describe("jobMetaOf (작업 탭·대화 개요 공용 한 줄)", () => {
  const [bash] = applyTasksUpdate([], [task], 0);

  it("명령: 상태 · 경과 (종류를 쓰지 않음, 실행 중도 글로)", () => {
    expect(bash && jobMetaOf(bash, 3_000)).toEqual(["실행 중", "3초"]);
  });

  it("서브에이전트: 종류 · 상태 · 경과 · 토큰", () => {
    const agent = bash && {
      ...bash,
      kind: "agent" as const,
      subagentType: "Explore",
      status: "completed",
      endedAt: 1_000,
      usage: { totalTokens: 9_800, toolUses: 0, durationMs: 1_000 },
    };
    expect(agent && jobMetaOf(agent, 5_000)).toEqual(["Explore", "완료", "1초", "9.8k 토큰"]);
  });

  it("실패면 CLI 요약의 종료 코드를 원인으로 (영어 요약은 쓰지 않음)", () => {
    const failed = bash && {
      ...bash,
      status: "failed",
      endedAt: 2_000,
      summary: 'Background command "npm test" failed with exit code 1',
    };
    expect(failed && jobMetaOf(failed, 5_000)).toEqual(["실패", "종료 코드 1", "2초"]);
    expect(failed && jobMetaOf({ ...failed, summary: null }, 5_000)).toEqual(["실패", "2초"]);
  });
});

describe("jobGroupsOf · clearFinishedJobs (목업 14-08)", () => {
  const make = (taskId: string, status: string, endedAt: number | null, backgrounded = true): Job =>
    ({ ...applyTasksUpdate([], [{ ...task, taskId }], 0)[0], status, endedAt, backgrounded }) as Job;
  const jobs = [
    make("old-done", "completed", 1_000),
    make("dev", "running", null),
    make("fresh-fail", "failed", FINISHED_JOB_TTL_MS),
    make("fg", "running", null, false),
  ];

  it("실행 중 · 끝난 지 30분 안의 종료됨, 각각 최근 것이 위, 포그라운드는 빠짐", () => {
    const groups = jobGroupsOf(jobs, FINISHED_JOB_TTL_MS + 1_000);
    expect(groups.running.map((job) => job.taskId)).toEqual(["dev"]);
    expect(groups.finished.map((job) => job.taskId)).toEqual(["fresh-fail"]);
    expect(jobGroupsOf(jobs, 2_000).finished.map((job) => job.taskId)).toEqual(["fresh-fail", "old-done"]);
  });

  it("지우기는 끝난 백그라운드 작업만, 없으면 같은 배열", () => {
    expect(clearFinishedJobs(jobs).map((job) => job.taskId)).toEqual(["dev", "fg"]);
    const none = [make("dev", "running", null)];
    expect(clearFinishedJobs(none)).toBe(none);
  });
});

describe("subagentStatOf · subagentStatText", () => {
  const job = (patch: Partial<Job>): Job =>
    ({
      taskId: "t",
      description: "조사",
      type: "local_agent",
      kind: "agent",
      toolUseId: "tu",
      subagentType: "Explore",
      backgrounded: false,
      status: "running",
      startedAt: 1_000,
      endedAt: null,
      outputFile: null,
      summary: null,
      progress: null,
      lastTool: null,
      usage: null,
      ...patch,
    }) as Job;

  it("실행 중은 지금까지 걸린 시간", () => {
    const stat = subagentStatOf(job({ usage: { totalTokens: 10, toolUses: 7, durationMs: 0 } }), 25_000);
    expect(stat).toEqual({ durationMs: 24_000, toolUses: 7, running: true });
    expect(subagentStatText(stat)).toBe("도구 7회 · 24초");
  });

  it("끝났으면 시작~끝 (실행 중 흐르던 초와 같은 기준), 도구 수를 모르면 시간만", () => {
    expect(
      subagentStatOf(job({ endedAt: 19_000, usage: { totalTokens: 1, toolUses: 5, durationMs: 3_000 } }), 99_000),
    ).toEqual({
      durationMs: 18_000,
      toolUses: 5,
      running: false,
    });
    expect(subagentStatText({ durationMs: 3_000, toolUses: null, running: false })).toBe("3초");
  });
});

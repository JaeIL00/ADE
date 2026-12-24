import { spawn } from "node:child_process";
import type { CheckResult, PlanChecks } from "#shared/domain/plan.mts";
import { gitTaskState } from "./git/task-state.mts";

export const CHECK_TIMEOUT_MS = 600_000;
export const TAIL_CHARS = 4000;

// 프로세스 그룹 전체 종료 (이미 없으면 무시)
const killGroup = (pid: number | undefined): void => {
  try {
    if (pid !== undefined) process.kill(-pid, "SIGKILL");
  } catch {
    // ESRCH: 그룹이 이미 사라짐
  }
};

// 명령 하나 실행 (보안: 명령은 렌더러가 저장소 설정에서 읽은 값만 오고, 개수·길이는 계약에서 제한)
const runOne = (root: string, command: string, timeout: number): Promise<CheckResult> =>
  new Promise((resolve) => {
    const start = Date.now();
    // 출력은 끝 TAIL_CHARS만 유지
    const state = { tail: "", done: false };
    const finish = (exitCode: number | null, extra = ""): void => {
      if (state.done) return;
      state.done = true;
      clearTimeout(timer);
      // 정상 종료 뒤 남은 백그라운드 자식도 정리
      killGroup(child.pid);
      resolve({
        command,
        passed: exitCode === 0,
        exitCode,
        tail: (state.tail || extra).slice(-TAIL_CHARS),
        ms: Date.now() - start,
      });
    };
    const child = spawn("/bin/sh", ["-c", command], {
      cwd: root,
      detached: true,
      env: { ...process.env, CI: "1", FORCE_COLOR: "0" },
    });
    const timer = setTimeout(() => {
      killGroup(child.pid);
      finish(null);
    }, timeout);
    const collect = (chunk: string): void => {
      state.tail = (state.tail + chunk).slice(-TAIL_CHARS);
    };
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    child.on("error", (e) => finish(null, e.message));
    // 출력이 다 읽히도록 close를 기다리되, 남은 자식이 파이프를 쥐어도 최대 500ms만 지연
    child.on("exit", (code) => {
      child.once("close", () => finish(code));
      setTimeout(() => finish(code), 500).unref();
    });
  });

/**
 * 검사 명령을 순서대로 실행 (앞이 실패해도 계속)
 * @param root - 작업 폴더
 * @param commands - 실행할 셸 명령
 * @returns 명령별 결과와 검사한 코드의 트리·HEAD
 */
export const runChecks = async (
  root: string,
  commands: readonly string[],
  deps: { timeoutMs?: number; now?: () => number } = {},
): Promise<PlanChecks> => {
  const { timeoutMs = CHECK_TIMEOUT_MS, now = Date.now } = deps;
  // 실행 전 지문 = 검사한 코드
  const state = await gitTaskState(root, null);
  const results = await commands.reduce<Promise<readonly CheckResult[]>>(
    async (prev, command) => [...(await prev), await runOne(root, command, timeoutMs)],
    Promise.resolve([]),
  );
  return {
    results: [...results],
    tree: state.ok ? state.value.tree : null,
    // 커밋하지 않은 변경 위에서 돌린 결과는 어느 커밋의 결과도 아님
    head: state.ok && !state.value.uncommitted ? state.value.head : null,
    at: now(),
  };
};

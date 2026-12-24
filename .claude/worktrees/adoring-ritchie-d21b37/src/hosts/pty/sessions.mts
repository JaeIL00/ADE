import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import { basename } from "node:path";
import * as nodePty from "node-pty";
import { FALLBACK_PATH, LOGIN_TIMEOUT_MS } from "#shared/domain/shell.mts";
import type { PtyEvent } from "#shared/ipc/pty.contract.mts";
import { type IpcResult, type HostReportMessage, ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import { createBatcher } from "./batch.mts";
import { type FlowControl, createFlowControl } from "./flow-control.mts";
import type { LoginCheck, LoginCheckResult } from "./login-check.mts";

// node-pty에서 쓰는 부분만 (테스트 주입용)
export type PtyProcessLike = {
  readonly pid: number;
  readonly onData: (listener: (data: string) => void) => unknown;
  readonly onExit: (listener: (event: { exitCode: number }) => void) => unknown;
  readonly write: (data: string) => void;
  readonly resize: (cols: number, rows: number) => void;
  readonly kill: () => void;
  // 출력 읽기 멈춤·다시 시작 (흐름 제어)
  readonly pause?: () => void;
  readonly resume?: () => void;
  // 전경 프로세스 이름 (셸이면 셸 이름, npm run dev면 node 등). node-pty가 읽을 때마다 OS에 물음
  readonly process?: string;
};

type SpawnOptions = {
  readonly name: string;
  readonly cols: number;
  readonly rows: number;
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
};
type Spawn = (file: string, args: readonly string[], options: SpawnOptions) => PtyProcessLike;

type SessionDeps = {
  readonly emit: (event: PtyEvent) => void;
  // 자식 PID 보고 (Host가 비정상 종료되면 Main이 정리, ARCH 3.2)
  readonly report: (message: HostReportMessage) => void;
  readonly spawn?: Spawn;
  readonly shell?: string;
  readonly batchMs?: number;
  // 전경 프로세스 확인 주기 (ms). 출력 없이 도는 명령(sleep·dev 서버 대기)도 잡으려고 주기적으로 봄
  readonly processPollMs?: number;
  // 로그인 초기화 확인 (목업 09-09 ②). 없으면 확인하지 않음 — Host 진입점이 실제 확인을 넘김
  readonly checkLogin?: (shell: string, env: NodeJS.ProcessEnv) => LoginCheck;
  readonly loginTimeoutMs?: number;
};

// 초기화 파일을 읽지 않는 인자: 폴백 셸이 같은 초기화에서 다시 멈추거나 실패하지 않게 (모르는 셸은 인자 없이)
const NO_RC_ARGS: Readonly<Record<string, readonly string[]>> = {
  zsh: ["-f"],
  bash: ["--noprofile", "--norc"],
  fish: ["--no-config"],
};
export const noRcArgsOf = (shellPath: string): readonly string[] => NO_RC_ARGS[basename(shellPath)] ?? [];

// 로그인 초기화를 지켜보는 동안의 상태: pending = 확인이 아직 끝나지 않음, failed = 확인은 실패했지만 셸은 살아 있음
type LoginWatch = {
  readonly state: "pending" | "failed";
  readonly timer: ReturnType<typeof setTimeout>;
  readonly cancel: () => void;
};

type Launch = Size & { readonly cwd: string };

type Size = { readonly cols: number; readonly rows: number };

const defaultSpawn: Spawn = (file, args, options) => nodePty.spawn(file, [...args], options);

const isDirectory = (path: string): Promise<boolean> =>
  stat(path).then(
    (info) => info.isDirectory(),
    () => false,
  );

const unknownTerminal = (terminalId: string): IpcResult<never> =>
  err(ipcError("INVALID_INPUT", `종료되었거나 없는 터미널입니다: ${terminalId}`));

/**
 * 터미널 세션 (TM-01~03): 사용자 로그인 셸, 출력 16ms 묶음, 종료 시 PID 보고
 */
export const createPtySessions = ({
  emit,
  report,
  spawn = defaultSpawn,
  shell,
  batchMs = 16,
  processPollMs = 500,
  checkLogin,
  loginTimeoutMs = LOGIN_TIMEOUT_MS,
}: SessionDeps) => {
  const sessions = new Map<string, PtyProcessLike>();
  // 마지막으로 알린 전경 프로세스: 바뀔 때만 pty.process (목업 09-03 탭 이름·실행 중 점·닫기 확인)
  const foreground = new Map<string, string>();
  const announce = (terminalId: string, name: string): void => {
    foreground.set(terminalId, name);
    emit({ type: "pty.process", terminalId, process: name });
  };
  const checkForeground = (): void =>
    sessions.forEach((session, terminalId) => {
      const name = session.process;
      name !== undefined && name !== foreground.get(terminalId) && announce(terminalId, name);
    });
  const poll = setInterval(checkForeground, processPollMs);
  // 확인 타이머 때문에 Host가 끝나지 못하는 일이 없게
  poll.unref?.();
  // 터미널별 흐름 제어: 보낸 출력과 Renderer가 반영했다고 알린 출력의 차이로 셸을 멈추고 다시 흐르게 함
  const flows = new Map<string, FlowControl>();
  const batcher = createBatcher(batchMs, (terminalId, data) => {
    emit({ type: "pty.data", terminalId, data });
    flows.get(terminalId)?.sent(data.length);
  });
  // Host 환경은 Main이 넘긴 로그인 셸 환경 (TM-02)
  const shellPath = shell ?? process.env["SHELL"] ?? "/bin/zsh";

  // 존재하는 터미널에만 동작
  const withSession = (
    terminalId: string,
    run: (session: PtyProcessLike) => void,
  ): IpcResult<Record<string, never>> => {
    const session = sessions.get(terminalId);
    session && run(session);
    return session ? ok({}) : unknownTerminal(terminalId);
  };

  const baseEnv: NodeJS.ProcessEnv = {
    ...process.env,
    TERM: "xterm-256color",
    COLORTERM: "truecolor",
    TERM_PROGRAM: "claude-ade",
  };
  // 터미널별 작업 폴더·크기 (폴백 셸을 같은 자리에 다시 띄움)
  const launches = new Map<string, Launch>();
  // 로그인 초기화를 지켜보는 터미널
  const logins = new Map<string, LoginWatch>();
  // 이 Host에서 초기화가 한 번 끝까지 돌았으면 다음 터미널부터는 확인하지 않음 (rc를 두 번 돌리는 비용)
  const verified = { login: false };

  // 지켜보기를 끝냄. 확인이 아직 돌면 정리 (끝난 확인의 프로세스 그룹은 rc가 띄운 agent 등일 수 있어 건드리지 않음)
  const stopWatch = (terminalId: string): void => {
    const watch = logins.get(terminalId);
    watch && clearTimeout(watch.timer);
    watch?.state === "pending" && watch.cancel();
    logins.delete(terminalId);
  };

  // 셸이 스스로 끝남: 남은 출력 → 종료 알림
  const finish = (terminalId: string, exitCode: number): void => {
    stopWatch(terminalId);
    batcher.flush(terminalId);
    flows.get(terminalId)?.dispose();
    flows.delete(terminalId);
    sessions.delete(terminalId);
    launches.delete(terminalId);
    foreground.delete(terminalId);
    emit({ type: "pty.exit", terminalId, code: exitCode });
  };

  // 로그인 초기화 실패·시간 초과: 같은 터미널 자리에 rc 없이 최소 PATH 셸을 띄우고 알림 (사용은 막지 않음)
  const fallback = (
    terminalId: string,
    reason: { readonly reason: "timeout" | "exit"; readonly code: number | null },
    stuck: PtyProcessLike | null,
  ): void => {
    stopWatch(terminalId);
    // 초기화가 찍은 오류 줄을 먼저 (폴백 셸 출력과 섞이지 않게)
    batcher.flush(terminalId);
    spawnShell(terminalId, "fallback");
    // 멈춘 로그인 셸은 새 셸을 등록한 뒤 종료 (그 종료는 지난 셸이라 터미널 종료로 알리지 않음)
    stuck?.kill();
    emit({ type: "pty.loginFallback", terminalId, ...reason, path: FALLBACK_PATH, timeoutMs: loginTimeoutMs });
  };

  const onShellExit = (terminalId: string, session: PtyProcessLike, exitCode: number): void => {
    report({ type: "child-exited", pid: session.pid });
    const current = sessions.get(terminalId) === session;
    // 초기화를 지켜보는 동안 로그인 셸이 0이 아닌 코드로 끝남 = 초기화 실패 (사용자가 닫은 경우는 kill에서 지켜보기를 멈춤)
    const loginFailed = current && logins.has(terminalId) && exitCode !== 0;
    loginFailed && fallback(terminalId, { reason: "exit", code: exitCode }, null);
    current && !loginFailed && finish(terminalId, exitCode);
  };

  // 로그인 셸(-l) 또는 폴백 셸(rc 없이, 최소 PATH)을 띄워 터미널에 연결
  const spawnShell = (terminalId: string, mode: "login" | "fallback"): PtyProcessLike | null => {
    const launch = launches.get(terminalId);
    const session = launch
      ? spawn(shellPath, mode === "login" ? ["-l"] : noRcArgsOf(shellPath), {
          name: "xterm-256color",
          cols: launch.cols,
          rows: launch.rows,
          cwd: launch.cwd,
          env: mode === "login" ? baseEnv : { ...baseEnv, PATH: FALLBACK_PATH },
        })
      : null;
    session?.onData((data) => batcher.push(terminalId, data));
    session?.onExit(({ exitCode }) => onShellExit(terminalId, session, exitCode));
    session && flows.get(terminalId)?.dispose();
    session && sessions.set(terminalId, session);
    session &&
      flows.set(terminalId, createFlowControl({ pause: () => session.pause?.(), resume: () => session.resume?.() }));
    session && report({ type: "child-spawned", pid: session.pid });
    return session;
  };

  // 확인 결과: ok면 지켜보기를 끝냄, failed는 셸이 살아 있으면 그대로 둠 (오류는 셸 화면에 보임 — 추측해 바꾸지 않음)
  const onLoginChecked = (terminalId: string, result: LoginCheckResult): void => {
    const watch = logins.get(terminalId);
    result.kind === "ok" && (verified.login = true);
    // 끝난 확인은 pending이 아님 — 먼저 바꿔 두어 stopWatch가 정리하지 않게
    watch && logins.set(terminalId, { ...watch, state: "failed" });
    result.kind === "ok" && stopWatch(terminalId);
  };

  // 제한 시간: 확인이 아직 끝나지 않았으면 초기화가 멈춘 것으로 보고 폴백
  const onLoginTimeout = (terminalId: string): void => {
    const stuck = logins.get(terminalId)?.state === "pending" ? (sessions.get(terminalId) ?? null) : null;
    stopWatch(terminalId);
    stuck && fallback(terminalId, { reason: "timeout", code: null }, stuck);
  };

  const watchLogin = (terminalId: string): void => {
    const check = checkLogin && !verified.login ? checkLogin(shellPath, baseEnv) : null;
    check &&
      logins.set(terminalId, {
        state: "pending",
        cancel: check.cancel,
        timer: setTimeout(() => onLoginTimeout(terminalId), loginTimeoutMs),
      });
    void check?.done.then((result) => onLoginChecked(terminalId, result));
  };

  return {
    create: async ({ cwd, cols, rows }: Size & { readonly cwd: string }) => {
      const exists = await isDirectory(cwd);
      const terminalId = randomUUID();
      exists && launches.set(terminalId, { cwd, cols, rows });
      const session = exists ? spawnShell(terminalId, "login") : null;
      session && watchLogin(terminalId);
      return session
        ? ok({ terminalId, shell: basename(shellPath) })
        : err(ipcError("FILE_NOT_FOUND", `터미널 작업 폴더가 없습니다: ${cwd}`));
    },
    write: ({ terminalId, data }: { readonly terminalId: string; readonly data: string }) =>
      withSession(terminalId, (session) => session.write(data)),
    resize: ({ terminalId, cols, rows }: Size & { readonly terminalId: string }) =>
      withSession(terminalId, (session) => {
        // 폴백 셸을 다시 띄울 때 지금 크기로
        const launch = launches.get(terminalId);
        launch && launches.set(terminalId, { ...launch, cols, rows });
        session.resize(cols, rows);
      }),
    // 사용자가 닫은 셸의 종료는 로그인 실패가 아님
    kill: ({ terminalId }: { readonly terminalId: string }) =>
      withSession(terminalId, (session) => {
        stopWatch(terminalId);
        session.kill();
      }),
    // Renderer가 화면에 반영한 출력 글자 수 (끝난 터미널의 늦은 확인은 무시)
    ack: ({
      terminalId,
      chars,
    }: {
      readonly terminalId: string;
      readonly chars: number;
    }): IpcResult<Record<string, never>> => {
      flows.get(terminalId)?.acked(chars);
      return ok({});
    },
    killAll: (): void => {
      clearInterval(poll);
      [...logins.keys()].forEach(stopWatch);
      [...sessions.values()].forEach((session) => session.kill());
      [...flows.values()].forEach((flow) => flow.dispose());
      batcher.dispose();
    },
  };
};

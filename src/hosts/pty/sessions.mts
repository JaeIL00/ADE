import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename } from "node:path";
import * as nodePty from "node-pty";
import type { PtyEvent } from "#shared/ipc/pty.contract.mts";
import { RSSH_MASTER_ARGS } from "#shared/domain/rssh.mts";
import { type IpcResult, type HostReportMessage, ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import { createBatcher } from "./batch.mts";
import { type FlowControl, createFlowControl } from "./flow-control.mts";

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
};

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

  // 프로그램을 pty로 띄우고 출력·종료·PID를 연결 (cwd가 폴더가 아니면 띄우지 않음)
  const start = async (file: string, args: readonly string[], cwd: string, { cols, rows }: Size) => {
    const exists = await isDirectory(cwd);
    const terminalId = randomUUID();
    const session = exists
      ? spawn(file, args, {
          name: "xterm-256color",
          cols,
          rows,
          cwd,
          env: { ...process.env, TERM: "xterm-256color", COLORTERM: "truecolor", TERM_PROGRAM: "claude-ade" },
        })
      : null;
    session?.onData((data) => batcher.push(terminalId, data));
    session?.onExit(({ exitCode }) => {
      // 종료 직전 출력 먼저, 그다음 종료 알림
      batcher.flush(terminalId);
      flows.get(terminalId)?.dispose();
      flows.delete(terminalId);
      sessions.delete(terminalId);
      foreground.delete(terminalId);
      report({ type: "child-exited", pid: session.pid });
      emit({ type: "pty.exit", terminalId, code: exitCode });
    });
    session && sessions.set(terminalId, session);
    session &&
      flows.set(terminalId, createFlowControl({ pause: () => session.pause?.(), resume: () => session.resume?.() }));
    session && report({ type: "child-spawned", pid: session.pid });
    return session
      ? ok({ terminalId, shell: basename(file) })
      : err(ipcError("FILE_NOT_FOUND", `터미널 작업 폴더가 없습니다: ${cwd}`));
  };

  return {
    create: ({ cwd, ...size }: Size & { readonly cwd: string }) => start(shellPath, ["-l"], cwd, size),
    // ~/.ssh/config를 그대로 쓰도록 시스템 ssh에 Host 이름만 넘김 (--: 이름이 옵션으로 읽히지 않게)
    // 연결 공유 옵션: 이 창에서 로그인하면 그 서버를 다루는 Claude 대화가 같은 연결로 명령을 보냄
    createSsh: ({ alias, ...size }: Size & { readonly alias: string }) =>
      start("ssh", [...RSSH_MASTER_ARGS, "--", alias], homedir(), size),
    write: ({ terminalId, data }: { readonly terminalId: string; readonly data: string }) =>
      withSession(terminalId, (session) => session.write(data)),
    resize: ({ terminalId, cols, rows }: Size & { readonly terminalId: string }) =>
      withSession(terminalId, (session) => session.resize(cols, rows)),
    kill: ({ terminalId }: { readonly terminalId: string }) => withSession(terminalId, (session) => session.kill()),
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
    // 살아 있는 터미널 id (화면이 모두 떠났을 때 남은 셸 정리)
    ids: (): readonly string[] => [...sessions.keys()],
    killAll: (): void => {
      clearInterval(poll);
      [...sessions.values()].forEach((session) => session.kill());
      [...flows.values()].forEach((flow) => flow.dispose());
      batcher.dispose();
    },
  };
};

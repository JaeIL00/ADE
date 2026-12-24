import { MessageChannelMain, type UtilityProcess, type WebContents, utilityProcess } from "electron";
import agentHostPath from "../../hosts/agent/index.mts?modulePath";
import ptyHostPath from "../../hosts/pty/index.mts?modulePath";
import workspaceHostPath from "../../hosts/workspace/index.mts?modulePath";
import { HOST_PORT_CHANNEL } from "#shared/ipc/main.contract.mts";
import { HOST_NAMES, type HostControlMessage, type HostName, type HostReportMessage } from "#shared/ipc/rpc.mts";
import { recordCrash } from "../crash-policy.mts";
import { createLineSplitter } from "../log-lines.mts";
import type { ShellEnv } from "../shell-env.mts";

const HOST_PATHS: Readonly<Record<HostName, string>> = {
  agent: agentHostPath,
  workspace: workspaceHostPath,
  pty: ptyHostPath,
};

// 재시작 폭주 방지: 이 시간 안에 연속 종료되면 재시작 중단
const CRASH_WINDOW_MS = 10_000;
const MAX_QUICK_CRASHES = 3;
const RESTART_DELAY_MS = 500;
// ready 보고를 기다리는 최대 시간
const READY_TIMEOUT_MS = 10_000;

export type HostLogLevel = "info" | "warn";

type SupervisorOptions = {
  readonly env: ShellEnv;
  // restarting: 다시 띄우는지 (짧은 시간에 연속 종료되면 false → 사용자가 restart로 다시 시작)
  readonly onCrash: (host: HostName, exitCode: number, restarting: boolean) => void;
  // Host가 준비됨 (최초·재시작 모두): 제어 상태(신뢰 루트 등)를 다시 보냄
  readonly onReady?: (host: HostName) => void;
  // Host 표준 출력(info)·오류(warn) 한 줄씩 (앱 로그 파일로)
  readonly log?: (host: HostName, level: HostLogLevel, line: string) => void;
  // Host 보고 (Agent 상태 요약 등, PID 보고 제외)
  readonly onReport?: (host: HostName, report: HostReportMessage) => void;
  // 처음 연결할 때 띄우는 Host (pty: 터미널을 열기 전에는 필요 없음)
  readonly lazy?: readonly HostName[];
};

export type Supervisor = {
  readonly start: () => void;
  // Host가 준비된 뒤 포트 전달, 준비되지 않으면 false
  readonly connectRenderer: (host: HostName, contents: WebContents, workspaceId: string) => Promise<boolean>;
  // 준비된 Host에 제어 메시지 전송 (준비 전이면 준비 후 전송)
  readonly sendControl: (host: HostName, message: HostControlMessage) => void;
  // 재시작을 포기한(실행 중이 아닌) Host를 크래시 기록 없이 다시 띄움, 이미 실행 중이면 false
  readonly restart: (host: HostName) => boolean;
  // 실행 중인 Host의 PID (진단·E2E)
  readonly pidOf: (host: HostName) => number | undefined;
  readonly stop: () => void;
};

type HostState = {
  readonly process: UtilityProcess;
  // Host의 ready 보고 (포트 전달 전 대기)
  readonly ready: Promise<boolean>;
  readonly childPids: ReadonlySet<number>;
  readonly crashes: readonly number[];
};

// 남은 자식 프로세스 종료 (고아 방지, 3.2)
const killPids = (pids: ReadonlySet<number>): void =>
  [...pids].forEach((pid) => {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // 이미 종료된 프로세스
    }
  });

// PID 보고 반영
const applyReport = (pids: ReadonlySet<number>, report: HostReportMessage): ReadonlySet<number> =>
  report.type === "child-spawned"
    ? new Set([...pids, report.pid])
    : report.type === "child-exited"
      ? new Set([...pids].filter((pid) => pid !== report.pid))
      : pids;

// ready 보고 또는 종료·제한 시간까지 대기. 제한 시간을 넘기면 종료시켜 크래시 재시작으로 넘김
// (살려 두면 늦은 ready를 받지 않고 restart도 거절해 창을 닫을 때까지 멈춤)
const waitReady = (child: UtilityProcess): Promise<boolean> =>
  new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill();
      resolve(false);
    }, READY_TIMEOUT_MS);
    const done = (value: boolean): void => {
      clearTimeout(timer);
      resolve(value);
    };
    child.on("message", (report: HostReportMessage) => report.type === "ready" && done(true));
    child.once("exit", () => done(false));
  });

// utilityProcess 생성·감시·재시작·포트 중개 (3.2, 5.1)
export const createSupervisor = ({
  env,
  onCrash,
  onReady,
  log,
  onReport,
  lazy = [],
}: SupervisorOptions): Supervisor => {
  const hosts = new Map<HostName, HostState>();
  const flags = { stopping: false };
  // 한 번이라도 띄운 Host (지연 Host가 재시작을 포기했으면 연결 요청으로 되살리지 않음)
  const started = new Set<HostName>();
  // 크래시 뒤 다시 띄우기 대기 (stop하면 취소)
  const restarts = new Set<ReturnType<typeof setTimeout>>();

  const update = (name: HostName, patch: Partial<HostState>): void => {
    const current = hosts.get(name);
    current && hosts.set(name, { ...current, ...patch });
  };

  const spawn = (name: HostName, crashes: readonly number[]): void => {
    started.add(name);
    const child = utilityProcess.fork(HOST_PATHS[name], [], {
      env: { ...env },
      serviceName: `Claude ADE ${name} host`,
      // 표준 출력을 받아 앱 로그로 (inherit이면 패키지 앱에서 사라짐)
      stdio: "pipe",
    });
    const out = createLineSplitter((line) => log?.(name, "info", line));
    const errOut = createLineSplitter((line) => log?.(name, "warn", line));
    child.stdout?.on("data", (chunk: Buffer) => out.push(chunk.toString("utf8")));
    child.stderr?.on("data", (chunk: Buffer) => errOut.push(chunk.toString("utf8")));
    const ready = waitReady(child);
    hosts.set(name, { process: child, ready, childPids: new Set(), crashes });
    void ready.then((isReady) => isReady && hosts.get(name)?.process === child && onReady?.(name));

    child.on("message", (report: HostReportMessage) => {
      update(name, { childPids: applyReport(hosts.get(name)?.childPids ?? new Set(), report) });
      report.type === "agent-status" && onReport?.(name, report);
    });

    child.on("exit", (exitCode) => {
      out.flush();
      errOut.flush();
      const state = hosts.get(name);
      killPids(state?.childPids ?? new Set());
      hosts.delete(name);
      const nextCrashes = recordCrash(state?.crashes ?? [], Date.now(), CRASH_WINDOW_MS);
      const shouldRestart = !flags.stopping && nextCrashes.length <= MAX_QUICK_CRASHES;

      !flags.stopping && onCrash(name, exitCode, shouldRestart);
      const timer = shouldRestart
        ? setTimeout(() => {
            restarts.delete(timer as ReturnType<typeof setTimeout>);
            // 기다리는 사이 stop(창 닫기·보관)했으면 띄우지 않음
            flags.stopping || spawn(name, nextCrashes);
          }, RESTART_DELAY_MS)
        : null;
      timer && restarts.add(timer);
    });
  };

  return {
    start: () => HOST_NAMES.filter((name) => !lazy.includes(name)).forEach((name) => spawn(name, [])),

    // Host ↔ Renderer 포트 직결 (A6)
    connectRenderer: async (name, contents, workspaceId) => {
      // 지연 Host는 처음 연결할 때 띄움 (재시작을 포기한 뒤에는 restart로만)
      const fresh = lazy.includes(name) && !started.has(name) && !flags.stopping;
      fresh && spawn(name, []);
      const state = hosts.get(name);
      const ready = state ? await state.ready : false;
      // 기다리는 사이 재시작됐으면 현재 프로세스로 보냄
      const host = ready ? hosts.get(name)?.process : undefined;
      // Host가 없으면 채널을 만들지 않음 (쓰지 않는 포트가 GC까지 열려 있지 않게)
      const channel = host ? new MessageChannelMain() : null;
      channel && host?.postMessage({ type: "renderer-port" } satisfies HostControlMessage, [channel.port1]);
      channel && contents.postMessage(HOST_PORT_CHANNEL, { host: name, workspaceId }, [channel.port2]);
      return host !== undefined;
    },

    sendControl: (name, message) => {
      const state = hosts.get(name);
      void state?.ready.then((isReady) => isReady && hosts.get(name)?.process.postMessage(message));
    },

    restart: (name) => {
      const running = hosts.has(name) || flags.stopping;
      running || spawn(name, []);
      return !running;
    },

    pidOf: (name) => hosts.get(name)?.process.pid,

    stop: () => {
      flags.stopping = true;
      restarts.forEach((timer) => clearTimeout(timer));
      restarts.clear();
      [...hosts.values()].forEach((state) => {
        killPids(state.childPids);
        state.process.kill();
      });
      hosts.clear();
    },
  };
};

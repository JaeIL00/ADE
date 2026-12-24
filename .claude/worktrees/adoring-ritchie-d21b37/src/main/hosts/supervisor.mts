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
};

export type Supervisor = {
  readonly start: () => void;
  // Host가 준비된 뒤 포트 전달, 준비되지 않으면 false
  readonly connectRenderer: (host: HostName, contents: WebContents) => Promise<boolean>;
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

// ready 보고 또는 종료·제한 시간까지 대기
const waitReady = (child: UtilityProcess): Promise<boolean> =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), READY_TIMEOUT_MS);
    const done = (value: boolean): void => {
      clearTimeout(timer);
      resolve(value);
    };
    child.on("message", (report: HostReportMessage) => report.type === "ready" && done(true));
    child.once("exit", () => done(false));
  });

// utilityProcess 생성·감시·재시작·포트 중개 (3.2, 5.1)
export const createSupervisor = ({ env, onCrash, onReady, log }: SupervisorOptions): Supervisor => {
  const hosts = new Map<HostName, HostState>();
  const flags = { stopping: false };

  const update = (name: HostName, patch: Partial<HostState>): void => {
    const current = hosts.get(name);
    current && hosts.set(name, { ...current, ...patch });
  };

  // Agent ↔ Workspace 간 포트 연결
  const sendPeerPorts = (agent: UtilityProcess, workspace: UtilityProcess): void => {
    const { port1, port2 } = new MessageChannelMain();
    agent.postMessage({ type: "peer-port", peer: "workspace" } satisfies HostControlMessage, [port1]);
    workspace.postMessage({ type: "peer-port", peer: "agent" } satisfies HostControlMessage, [port2]);
  };

  // 두 Host가 모두 준비된 뒤 연결
  const linkPeers = async (): Promise<void> => {
    const agent = hosts.get("agent");
    const workspace = hosts.get("workspace");
    const ready = agent && workspace ? (await Promise.all([agent.ready, workspace.ready])).every(Boolean) : false;
    ready && agent && workspace && sendPeerPorts(agent.process, workspace.process);
  };

  const spawn = (name: HostName, crashes: readonly number[]): void => {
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

    child.on("message", (report: HostReportMessage) =>
      update(name, { childPids: applyReport(hosts.get(name)?.childPids ?? new Set(), report) }),
    );

    child.on("exit", (exitCode) => {
      out.flush();
      errOut.flush();
      const state = hosts.get(name);
      killPids(state?.childPids ?? new Set());
      hosts.delete(name);
      const nextCrashes = recordCrash(state?.crashes ?? [], Date.now(), CRASH_WINDOW_MS);
      const shouldRestart = !flags.stopping && nextCrashes.length <= MAX_QUICK_CRASHES;

      !flags.stopping && onCrash(name, exitCode, shouldRestart);
      shouldRestart &&
        setTimeout(() => {
          spawn(name, nextCrashes);
          name !== "pty" && void linkPeers();
        }, RESTART_DELAY_MS);
    });
  };

  return {
    start: () => {
      HOST_NAMES.forEach((name) => spawn(name, []));
      void linkPeers();
    },

    // Host ↔ Renderer 포트 직결 (A6)
    connectRenderer: async (name, contents) => {
      const state = hosts.get(name);
      const ready = state ? await state.ready : false;
      // 기다리는 사이 재시작됐으면 현재 프로세스로 보냄
      const host = ready ? hosts.get(name)?.process : undefined;
      // Host가 없으면 채널을 만들지 않음 (쓰지 않는 포트가 GC까지 열려 있지 않게)
      const channel = host ? new MessageChannelMain() : null;
      channel && host?.postMessage({ type: "renderer-port" } satisfies HostControlMessage, [channel.port1]);
      channel && contents.postMessage(HOST_PORT_CHANNEL, { host: name }, [channel.port2]);
      return host !== undefined;
    },

    sendControl: (name, message) => {
      const state = hosts.get(name);
      void state?.ready.then((isReady) => isReady && hosts.get(name)?.process.postMessage(message));
    },

    restart: (name) => {
      const running = hosts.has(name) || flags.stopping;
      running || spawn(name, []);
      !running && name !== "pty" && void linkPeers();
      return !running;
    },

    pidOf: (name) => hosts.get(name)?.process.pid,

    stop: () => {
      flags.stopping = true;
      [...hosts.values()].forEach((state) => {
        killPids(state.childPids);
        state.process.kill();
      });
      hosts.clear();
    },
  };
};

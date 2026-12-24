import { monitorEventLoopDelay } from "node:perf_hooks";
import type { MessagePortMain } from "electron";
import type { CommandMap, HostControlMessage, HostName, HostReportMessage } from "#shared/ipc/rpc.mts";
import { ok } from "#shared/result.mts";
import { type Handlers, type RpcServer, serveRpc } from "./server.mts";

// 연결된 모든 Renderer 포트로 스트림 이벤트를 보내는 허브 (핸들러보다 먼저 만들어 주입)
export type EventHub<E> = {
  readonly emit: (event: E) => void;
  // 반환값: 연결 해제 함수
  readonly attach: (server: RpcServer<E>) => () => void;
};

export const createEventHub = <E,>(): EventHub<E> => {
  const servers = new Set<RpcServer<E>>();
  return {
    emit: (event) => servers.forEach((server) => server.emit(event)),
    attach: (server) => {
      servers.add(server);
      return () => void servers.delete(server);
    },
  };
};

type HostOptions<M extends CommandMap, E> = {
  readonly name: HostName;
  readonly commands: M;
  readonly handlers: Handlers<M>;
  // Host 간 포트 수신 (3.2): Agent ↔ Workspace
  readonly onPeer?: (peer: HostName, port: MessagePortMain) => void;
  // 포트 외 제어 메시지 (trusted-roots·cli-config)
  readonly onControl?: (message: HostControlMessage) => void;
  readonly events?: EventHub<E>;
};

// 자식 프로세스 PID를 Main에 보고 (비정상 종료 시 정리용, 3.2)
export const reportChild = (message: HostReportMessage): void => process.parentPort.postMessage(message);

// 추적 주기와, 이보다 오래 막혔을 때만 기록
const LOOP_TRACE_INTERVAL_MS = 2_000;
const LOOP_TRACE_MIN_MS = 50;

// 이벤트 루프 지연 기록 (ADE_TRACE=1): 동기 작업(파싱 등)이 Host를 막은 시간을 앱 로그로
const traceEventLoop = (name: HostName): void => {
  const histogram = monitorEventLoopDelay({ resolution: 10 });
  histogram.enable();
  setInterval(() => {
    const maxMs = Math.round(histogram.max / 1e6);
    maxMs >= LOOP_TRACE_MIN_MS && console.info(`[${name}-host] [trace] 이벤트 루프 지연 최대 ${maxMs}ms`);
    histogram.reset();
  }, LOOP_TRACE_INTERVAL_MS).unref();
};

// utilityProcess 진입점 공통 처리: Main이 보낸 포트에 RPC 서버 연결
export const startHost = <M extends CommandMap, E = never>({
  name,
  commands,
  handlers,
  onPeer,
  onControl,
  events,
}: HostOptions<M, E>): void => {
  // Renderer 포트에 RPC 서버를 붙이고, 포트가 닫히면 이벤트 허브에서 뗌
  const connectRenderer = (port: MessagePortMain): void => {
    // serveRpc는 events 유무와 관계없이 항상 실행 (events?.attach(serveRpc(...))는 인자까지 건너뜀)
    const server = serveRpc<M, E>(port, commands, handlers);
    const detach = events?.attach(server);
    detach && port.on("close", detach);
  };

  process.parentPort.on("message", ({ data, ports }) => {
    const message = data as HostControlMessage;
    const [port] = ports;
    port && message.type === "renderer-port" && connectRenderer(port);
    port && message.type === "peer-port" && onPeer?.(message.peer, port);
    message.type !== "renderer-port" && message.type !== "peer-port" && onControl?.(message);
  });
  // Main이 종료(SIGTERM)하면 exit 리스너(셸·서버 정리)가 돌도록 정상 종료로 바꿈
  process.once("SIGTERM", () => process.exit(0));
  process.env["ADE_TRACE"] && traceEventLoop(name);
  // 리스너 등록 후 준비 알림: Main은 이 신호 전에는 포트를 보내지 않음
  reportChild({ type: "ready" });
  console.info(`[${name}-host] 시작 pid=${process.pid}`);
};

// 공통 ping 핸들러
export const pingHandler = (name: HostName) => () =>
  ok({
    host: name,
    pid: process.pid,
    uptimeMs: Math.round(process.uptime() * 1000),
  });

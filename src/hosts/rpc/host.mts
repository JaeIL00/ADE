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

type EventHubOptions = {
  // 연결된 Renderer 포트 수가 바뀜 (모두 닫혔는지 확인용)
  readonly onCountChange?: (count: number) => void;
};

export const createEventHub = <E,>({ onCountChange }: EventHubOptions = {}): EventHub<E> => {
  const servers = new Set<RpcServer<E>>();
  return {
    emit: (event) => servers.forEach((server) => server.emit(event)),
    attach: (server) => {
      servers.add(server);
      onCountChange?.(servers.size);
      return () => {
        const removed = servers.delete(server);
        removed && onCountChange?.(servers.size);
      };
    },
  };
};

/**
 * 화면(Renderer 포트)이 모두 떠났을 때 남은 셸 정리 (Renderer 새로고침·크래시 뒤 새 화면은 이전 셸을 모름)
 * 0개가 된 순간의 셸을 기억했다가, 다시 연결되면 바로, 아무도 오지 않으면 유예 뒤 정리
 * 한 번이라도 연결된 뒤에만 셈 (Host가 막 떴을 때의 0개는 무시)
 * @param snapshot - 지금 살아 있는 셸 id
 * @param kill - 셸 하나 종료
 */
export const createOrphanReaper = (graceMs: number, snapshot: () => readonly string[], kill: (id: string) => void) => {
  const state: { seen: boolean; orphans: readonly string[] | null; timer: ReturnType<typeof setTimeout> | null } = {
    seen: false,
    orphans: null,
    timer: null,
  };
  const reap = (): void => {
    state.timer && clearTimeout(state.timer);
    state.timer = null;
    state.orphans?.forEach(kill);
    state.orphans = null;
  };
  return {
    count: (count: number): void => {
      const left = state.seen && count === 0;
      state.seen = state.seen || count > 0;
      // 다시 연결됨: 남겨 둔 셸은 이전 화면의 것
      count > 0 && state.orphans !== null && reap();
      left && (state.orphans = snapshot());
      left && (state.timer = setTimeout(reap, graceMs));
    },
  };
};

type HostOptions<M extends CommandMap, E> = {
  readonly name: HostName;
  readonly commands: M;
  readonly handlers: Handlers<M>;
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
    message.type !== "renderer-port" && onControl?.(message);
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

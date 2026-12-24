import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { MainCommands, MainEvent } from "#shared/ipc/main.contract.mts";
import type { CommandInput, CommandOutput, IpcResult } from "#shared/ipc/rpc.mts";

// preload는 Renderer 문맥에서 실행되지만 tsconfig.node.json에는 DOM 타입이 없어 쓰는 멤버만 선언
declare const window: {
  readonly location: { readonly origin: string };
  readonly postMessage: (message: unknown, targetOrigin: string, transfer: readonly unknown[]) => void;
};

// preload는 CJS 단일 번들이므로 계약은 타입만 가져오고 채널 이름은 직접 사용
const HOST_PORT_CHANNEL = "host-port";
const HOST_PORT_MESSAGE = "ade:host-port";
const MAIN_EVENT_CHANNEL = "main-event";

// Host 포트를 메인 월드로 전달: 대상 origin 지정, "*" 금지 (4.4)
ipcRenderer.on(HOST_PORT_CHANNEL, (event, message: { host: string; workspaceId: string }) =>
  window.postMessage(
    { type: HOST_PORT_MESSAGE, host: message.host, workspaceId: message.workspaceId },
    window.location.origin,
    event.ports,
  ),
);

// Main 이벤트 구독자: ipcRenderer 리스너는 하나만 두고 여기서 나눠 줌
// (구독마다 리스너를 달면 작업 공간 수만큼 늘어 MaxListeners 경고·이벤트마다 리스너 수만큼 처리)
const mainListeners = new Set<(event: MainEvent) => void>();
ipcRenderer.on(MAIN_EVENT_CHANNEL, (_event, payload: MainEvent) =>
  [...mainListeners].forEach((listener) => listener(payload)),
);

// Renderer에 노출하는 API
const ade = {
  platform: process.platform,

  // Main 명령 호출
  invoke: <C extends keyof MainCommands>(
    command: C,
    input: CommandInput<MainCommands, C>,
  ): Promise<IpcResult<CommandOutput<MainCommands, C>>> =>
    // 전송 자체가 실패해도(창 종료 중 등) 거부 대신 오류 결과로: 호출하는 쪽이 늘 결과만 처리
    ipcRenderer.invoke(command, input).catch((error: unknown) => ({
      ok: false as const,
      error: { code: "HANDLER_FAILED" as const, message: `요청을 보내지 못했습니다: ${String(error)}` },
    })),

  // Main 이벤트 구독
  onMainEvent: (listener: (event: MainEvent) => void): (() => void) => {
    // 같은 함수를 두 번 구독해도 따로 해제되게 감쌈
    const handler = (payload: MainEvent): void => listener(payload);
    mainListeners.add(handler);
    return () => void mainListeners.delete(handler);
  },

  // 드래그한 파일 경로 (File.path 제거 대응, 4.4)
  getPathForFile: (file: File): string => webUtils.getPathForFile(file),
} as const;

export type AdeApi = typeof ade;

contextBridge.exposeInMainWorld("ade", ade);

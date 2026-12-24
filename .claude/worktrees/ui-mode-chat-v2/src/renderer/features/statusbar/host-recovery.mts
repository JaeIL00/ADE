import { useEffect, useRef } from "react";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { type WorkspaceScope, activeScope, createScoped } from "../../stores/scope.mts";
import type { MainEvent } from "#shared/ipc/main.contract.mts";
import { HOST_LABEL, type HostName } from "#shared/ipc/rpc.mts";

/**
 * 재시작을 멈춘 Host 목록 갱신 (연속 크래시 → 추가, host.restarted → 제거)
 * @returns 바뀌지 않으면 같은 참조
 */
export const applyHostEvent = (stopped: ReadonlySet<HostName>, event: MainEvent): ReadonlySet<HostName> =>
  event.type === "host.crashed" && !event.restarting && !stopped.has(event.host)
    ? new Set([...stopped, event.host])
    : event.type === "host.restarted" && stopped.has(event.host)
      ? new Set([...stopped].filter((host) => host !== event.host))
      : stopped;

// 사용자에게 보여 줄 Host 이름 (공용 정의, Main 오류 문구와 같은 말)
export { HOST_LABEL };

type HostRecoveryState = { readonly stopped: ReadonlySet<HostName> };

// 멈춘 Host (작업 화면이 다시 마운트돼도 유지되도록 전역)
export const useHostRecoveryStore = createScoped<HostRecoveryState>()(() => ({ stopped: new Set() }));

/**
 * Main 이벤트 구독 (작업 공간마다 한 번): 그 작업 공간 Host의 크래시·재시작만 반영
 * @param scope - 멈춘 Host를 기록할 작업 공간 범위 (id가 이벤트의 workspaceId)
 * @returns 구독 해제
 */
export const startHostRecoverySync = (hasBridge: boolean, scope: WorkspaceScope = activeScope()): (() => void) =>
  hasBridge
    ? window.ade.onMainEvent((event) => {
        const mine =
          (event.type === "host.crashed" || event.type === "host.restarted") && event.workspaceId === scope.id;
        mine &&
          useHostRecoveryStore.of(scope).setState((state) => {
            const stopped = applyHostEvent(state.stopped, event);
            return stopped === state.stopped ? state : { stopped };
          });
      })
    : () => undefined;

// 이 작업 공간 Host의 멈춤·재시작을 따라감 (범위마다 한 번)
export const useHostRecoverySync = (scope: WorkspaceScope): void =>
  useEffect(() => startHostRecoverySync(hasAdeBridge(), scope), [scope]);

// 멈춘 Host 다시 시작 (그 작업 공간의 Host)
export const restartHost = (host: HostName, workspaceId: string): Promise<unknown> =>
  window.ade.invoke("host.restart", { host, workspaceId });

/**
 * 새로 멈춘 Host마다 한 번 알림 (토스트)
 * @param notify - 멈춘 Host
 */
export const useHostStoppedNotice = (notify: (host: HostName) => void): void => {
  const stopped = useHostRecoveryStore((state) => state.stopped);
  const notified = useRef<ReadonlySet<HostName>>(new Set());
  useEffect(() => {
    [...stopped].filter((host) => !notified.current.has(host)).forEach(notify);
    notified.current = stopped;
  }, [stopped, notify]);
};

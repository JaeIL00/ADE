import { useEffect, useRef } from "react";
import { create } from "zustand";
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
export const useHostRecoveryStore = create<HostRecoveryState>()(() => ({ stopped: new Set() }));

// Main 이벤트 구독 (앱 시작 시 한 번)
export const startHostRecoverySync = (hasBridge: boolean): (() => void) =>
  hasBridge
    ? window.ade.onMainEvent((event) =>
        useHostRecoveryStore.setState((state) => {
          const stopped = applyHostEvent(state.stopped, event);
          return stopped === state.stopped ? state : { stopped };
        }),
      )
    : () => undefined;

// 멈춘 Host 다시 시작 (요청한 창의 Host)
export const restartHost = (host: HostName): Promise<unknown> => window.ade.invoke("host.restart", { host });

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

import type { HostReportMessage } from "#shared/ipc/rpc.mts";

type TrackedChild = {
  readonly pid?: number | undefined;
  readonly once: (event: "exit", listener: () => void) => unknown;
};

/**
 * Host가 띄운 자식 프로세스를 Main에 보고 (Host가 비정상 종료해도 supervisor가 PID로 정리, 3.2)
 * @param report - 보통 reportChild (process.parentPort)
 */
export const trackChild = (child: TrackedChild, report: (message: HostReportMessage) => void): void => {
  const pid = child.pid;
  pid !== undefined && report({ type: "child-spawned", pid });
  pid !== undefined && child.once("exit", () => report({ type: "child-exited", pid }));
};

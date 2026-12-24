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

/**
 * 직접 띄우지 않는 자식(SDK가 띄우는 claude CLI 등)을 목록 차이로 보고: 부를 때마다 이전 목록과 비교
 * Host가 SIGKILL·OOM으로 죽으면 exit 정리가 돌지 않아 CLI가 고아로 남으므로 supervisor가 PID로 정리하게 함
 * @param list - 지금 자식 PID 목록 (읽지 못하면 null → 그 회차 건너뜀)
 * @returns 한 번 비교·보고하는 함수
 */
export const scanChildren = (
  list: () => Promise<readonly number[] | null>,
  report: (message: HostReportMessage) => void,
): (() => Promise<void>) => {
  const known = new Set<number>();
  return async () => {
    const pids = await list();
    const current = pids ? new Set(pids) : null;
    current && [...known].filter((pid) => !current.has(pid)).forEach((pid) => report({ type: "child-exited", pid }));
    current && [...current].filter((pid) => !known.has(pid)).forEach((pid) => report({ type: "child-spawned", pid }));
    current && known.clear();
    current?.forEach((pid) => known.add(pid));
  };
};

import { useEffect, useRef, useState } from "react";
import type { WorkspaceEvent } from "#shared/domain/fs-events.mts";
import type { WorkspaceCommands } from "#shared/ipc/workspace.contract.mts";
import type { HostClient } from "../ipc/host-client.mts";

type WorkspaceClient = HostClient<WorkspaceCommands, WorkspaceEvent>;

/**
 * 재시작한 Workspace Host에 열린 프로젝트를 다시 알림 (새 프로세스는 루트를 모름)
 * @returns 다시 열었는지
 */
export const reopenWorkspace = async (client: WorkspaceClient, root: string): Promise<boolean> =>
  (await client.request("workspace.open", { root })).ok;

/**
 * 다시 열어야 하는지: 열린 프로젝트가 있고, 이전에 연결했던 것과 다른 새 클라이언트 (크래시 후 재연결)
 * @param previous - 마지막으로 연결됐던 클라이언트 (처음이면 null)
 */
export const reopenNeeded = <T,>(previous: T | null, next: T | null, root: string | null): boolean =>
  root !== null && previous !== null && next !== null && previous !== next;

/**
 * Workspace Host 재연결 시 프로젝트 다시 열기 (끝날 때까지 작업 화면을 그리지 않음 → 새 쿼리 캐시로 다시 조회)
 * @param onFailed - 다시 열지 못했을 때 (폴더가 옮겨짐 등)
 * @returns 작업 화면을 그려도 되는지
 */
export const useWorkspaceReopen = (
  client: WorkspaceClient | null,
  root: string | null,
  onFailed: () => void,
): boolean => {
  const last = useRef<WorkspaceClient | null>(client);
  const [reopening, setReopening] = useState<WorkspaceClient | null>(null);
  useEffect(() => {
    const needed = reopenNeeded(last.current, client, root);
    client && (last.current = client);
    needed && client && root && setReopening(client);
    needed &&
      client &&
      root &&
      void reopenWorkspace(client, root).then((ok) => {
        setReopening((current) => (current === client ? null : current));
        ok || onFailed();
      });
  }, [client, root, onFailed]);
  // 재연결 직후 첫 렌더(효과 전)에도 그리지 않음: 새 Host에 루트가 없을 때 조회가 실패로 남지 않게
  return reopening === null && !reopenNeeded(last.current, client, root);
};

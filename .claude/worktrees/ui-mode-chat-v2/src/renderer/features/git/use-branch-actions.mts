import { useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import type { GitBranches } from "#shared/domain/git.mts";
import type { WorkspaceClient } from "../../queries/fs.mts";
import { applyWorkspaceEvent } from "../../queries/workspace-events.mts";
import { failureMessage } from "../../lib/error-text.mts";

// 브랜치 메뉴 동작 (GT-09): 실패는 원인 + 다음 행동 문구, 성공이면 null
export type BranchActions = {
  readonly load: () => Promise<GitBranches | null>;
  readonly switchTo: (name: string, remote: boolean) => Promise<string | null>;
  readonly create: (name: string) => Promise<string | null>;
};

/**
 * Workspace Host 브랜치 명령 묶음 (탐색기 브랜치 메뉴 등)
 */
export const useBranchActions = (client: WorkspaceClient): BranchActions => {
  const queryClient = useQueryClient();
  return useMemo(() => {
    // 워크트리 폴더는 .git이 파일이라 감시가 HEAD 변화를 못 봄: 전환하면 바로 브랜치·이력을 다시 읽음
    const switched = (): void => applyWorkspaceEvent(queryClient, { type: "git.changed", head: true, index: true });
    return {
      load: async () => {
        const result = await client.request("git.branches", {});
        return result.ok ? result.value : null;
      },
      switchTo: async (name, remote) => {
        const result = await client.request("git.switch", { name, remote });
        result.ok && switched();
        return result.ok ? null : failureMessage(`${name} 브랜치로 전환하지 못했습니다.`, result.error);
      },
      create: async (name) => {
        const result = await client.request("git.createBranch", { name });
        result.ok && switched();
        return result.ok ? null : result.error.message;
      },
    };
  }, [client, queryClient]);
};

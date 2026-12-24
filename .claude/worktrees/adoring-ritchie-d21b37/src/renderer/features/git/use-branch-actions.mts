import { useMemo } from "react";
import type { GitBranches } from "#shared/domain/git.mts";
import type { WorkspaceClient } from "../../queries/fs.mts";
import { failureMessage } from "../../lib/error-text.mts";

// 브랜치 메뉴 동작 (GT-09): 실패는 원인 + 다음 행동 문구, 성공이면 null
export type BranchActions = {
  readonly load: () => Promise<GitBranches | null>;
  readonly switchTo: (name: string, remote: boolean) => Promise<string | null>;
  readonly create: (name: string) => Promise<string | null>;
};

/**
 * Workspace Host 브랜치 명령 묶음 (타이틀 바·Git 패널 머리의 같은 메뉴)
 */
export const useBranchActions = (client: WorkspaceClient): BranchActions =>
  useMemo(
    () => ({
      load: async () => {
        const result = await client.request("git.branches", {});
        return result.ok ? result.value : null;
      },
      switchTo: async (name, remote) => {
        const result = await client.request("git.switch", { name, remote });
        return result.ok ? null : failureMessage(`${name} 브랜치로 전환하지 못했습니다.`, result.error);
      },
      create: async (name) => {
        const result = await client.request("git.createBranch", { name });
        return result.ok ? null : result.error.message;
      },
    }),
    [client],
  );

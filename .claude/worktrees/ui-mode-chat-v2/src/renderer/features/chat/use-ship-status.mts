import { type ShipInput, type ShipStatus, shipStatusOf } from "#shared/domain/ship-status.mts";
import type { PullRequestInfo } from "#shared/domain/pr.mts";
import type { WorkspaceShip } from "#shared/domain/workspace-snapshot.mts";
import { useDevPorts } from "../../stores/dev-ports.mts";
import {
  type WorkspaceClient,
  useCachedGitStatus,
  usePrLastGood,
  usePrLookup,
  useShipInfo,
} from "../../queries/fs.mts";

export type ShipView = {
  readonly status: ShipStatus;
  readonly input: ShipInput;
};

// Main에 보고할 출시 단계 (레일 hover 카드·개요·겹침): 숨김(깨끗한 기준 브랜치)이면 단계 없음
export type ShipReport = WorkspaceShip;

/**
 * 작업 진행 줄 상태 (설계 4.9): 기존 git.status + git.shipInfo + pr.lookup
 * @param base - 작업 공간의 기준 브랜치 (단일 작업이면 null → 원격 기본 브랜치)
 * @param isWorkspace - 작업 공간(worktree)인지
 * @returns 저장소가 아니거나 보일 것이 없으면 null
 */
export const useShipStatus = (
  client: WorkspaceClient,
  base: string | null,
  isWorkspace: boolean,
): { readonly view: ShipView | null; readonly report: ShipReport | null } => {
  const git = useCachedGitStatus().data ?? null;
  const ports = useDevPorts((state) => state.ports);
  const head = git && !git.branch.detached ? git.branch.head : null;
  const info = useShipInfo(client, base, head !== null);
  const remote = git !== null && git.noRemote !== true;
  const lookup = usePrLookup(client, head, head !== null && remote).data;
  const lastGood = usePrLastGood(head);
  // 일시적 조회 실패에도 마지막으로 확인한 PR을 유지 (목업 16-08과 같은 규칙)
  const pr: PullRequestInfo | null =
    lookup?.status === "found" ? lookup.pr : lookup?.status === "none" ? null : (lastGood?.lookup.pr ?? null);
  const input: ShipInput | null =
    git && head
      ? {
          branch: head,
          base: info?.base ?? base,
          uncommitted: git.files.length + (git.omitted ?? 0),
          commitsAhead: info?.commitsAhead ?? 0,
          behindBase: info?.behindBase ?? 0,
          hasUpstream: git.branch.upstream !== undefined,
          unpushed: git.branch.ahead,
          noRemote: !remote,
          pr,
          // 원격이 없으면 물을 곳이 없음, 아니면 조회가 답했거나 마지막으로 확인한 PR이 있을 때
          prKnown: !remote || lookup !== undefined || lastGood !== null,
          isWorkspace,
        }
      : null;
  const status = input ? shipStatusOf(input) : null;
  const report: ShipReport | null = git
    ? {
        steps: status ? status.steps.map(({ kind, state, label }) => ({ kind, state, label })) : [],
        uncommitted: git.files.length,
        merged: pr?.state === "merged",
        changed: [...new Set([...(info?.changed ?? []), ...git.files.map((file) => file.path)])].slice(0, 500),
        ports: [...ports],
        branch: head,
      }
    : null;
  return { view: input && status ? { status, input } : null, report };
};

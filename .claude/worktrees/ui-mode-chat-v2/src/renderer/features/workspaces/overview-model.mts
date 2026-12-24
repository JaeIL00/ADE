import type { WorkspaceInfo } from "#shared/domain/workspace.mts";
import type { WorkspacesSnapshot } from "#shared/domain/workspace-snapshot.mts";
import { railRowsOf, type WorkspaceRow } from "./workspace-model.mts";

// 모든 작업 공간 개요 묶음 (설계 4.7·6.5): 진행 중 · 정리할 수 있음(7일 넘게 활동 없고 PR 병합됨) · 보관됨

// 정리 제안 기준
export const STALE_MS = 7 * 24 * 60 * 60_000;

export type OverviewGroups = {
  readonly active: readonly WorkspaceRow[];
  readonly cleanable: readonly WorkspaceRow[];
  readonly archived: readonly WorkspaceInfo[];
};

// 마지막 활동 시각 (들어간 시각 · 턴이 끝난 시각 중 늦은 것)
const lastActivityOf = (row: WorkspaceRow): number =>
  Math.max(row.info.lastEnteredAt ?? row.info.createdAt, row.runtime?.status.lastTurnEndAt ?? 0);

/**
 * 개요 묶음 (저장소 폴더 작업 공간은 보관할 수 없어 정리 대상이 아님)
 */
export const overviewGroupsOf = (snapshot: WorkspacesSnapshot, now: number): OverviewGroups => {
  const rows = railRowsOf(snapshot);
  const cleanable = rows.filter(
    (row) => !row.info.isPrimary && row.runtime?.ship?.merged === true && now - lastActivityOf(row) > STALE_MS,
  );
  return {
    active: rows.filter((row) => !cleanable.includes(row)),
    cleanable,
    archived: snapshot.items.filter((item) => item.archived),
  };
};

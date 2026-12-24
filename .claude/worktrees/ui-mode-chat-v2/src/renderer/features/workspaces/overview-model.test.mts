import { expect, it } from "vitest";
import { primaryInfoOf } from "#shared/domain/workspace.mts";
import { EMPTY_SNAPSHOT } from "#shared/domain/workspace-snapshot.mts";
import { IDLE_AGENT_STATUS } from "#shared/domain/workspace-status.mts";
import { STALE_MS, overviewGroupsOf } from "./overview-model.mts";

const item = (id: string, patch = {}) => ({
  ...primaryInfoOf("/r", null, { color: 1, order: 0 }, null),
  id,
  name: id,
  path: `/w/${id}`,
  color: 1,
  isPrimary: false,
  ...patch,
});
const runtime = (merged: boolean) => ({
  status: IDLE_AGENT_STATUS,
  unseen: false,
  setup: null,
  ship: { steps: [], uncommitted: 0, merged, changed: [], ports: [], branch: null },
  open: false,
  queued: null,
  overlaps: [],
});

it("병합되고 7일 넘게 활동 없으면 정리할 수 있음, 보관된 것은 따로", () => {
  const now = STALE_MS * 3;
  const groups = overviewGroupsOf(
    {
      ...EMPTY_SNAPSHOT,
      repo: "/r",
      items: [
        primaryInfoOf("/r", "main", { color: 1, order: 0 }, null),
        item("old", { lastEnteredAt: 0 }),
        item("new", { lastEnteredAt: now - 1000 }),
        item("gone", { archived: true }),
      ],
      runtime: { old: runtime(true), new: runtime(true) },
    },
    now,
  );
  expect(groups.active.map((row) => row.info.id)).toEqual(["main", "new"]);
  expect(groups.cleanable.map((row) => row.info.id)).toEqual(["old"]);
  expect(groups.archived.map((info) => info.id)).toEqual(["gone"]);
});

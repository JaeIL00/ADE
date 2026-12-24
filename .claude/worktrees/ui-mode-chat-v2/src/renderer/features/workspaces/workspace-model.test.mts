import { describe, expect, it } from "vitest";
import { IDLE_AGENT_STATUS } from "#shared/domain/workspace-status.mts";
import { EMPTY_SNAPSHOT, type WorkspacesSnapshot } from "#shared/domain/workspace-snapshot.mts";
import { primaryInfoOf, type WorkspaceInfo } from "#shared/domain/workspace.mts";
import {
  isMultiWorkspace,
  hasSuggestionOf,
  planLineOfRow,
  othersAttentionOf,
  railAriaLabelOf,
  railRowsOf,
  switcherRowsOf,
} from "./workspace-model.mts";

const info = (id: string, name: string, color: number): WorkspaceInfo => ({
  ...primaryInfoOf("/r", null, { color: 1, order: 0 }, null),
  id,
  name,
  path: `/w/${name}`,
  color,
  isPrimary: false,
});

const runtime = (patch: Partial<typeof IDLE_AGENT_STATUS> = {}) => ({
  status: { ...IDLE_AGENT_STATUS, ...patch },
  unseen: false,
  setup: null,
  ship: null,
  open: true,
  queued: null,
  overlaps: [],
});

const snapshot: WorkspacesSnapshot = {
  ...EMPTY_SNAPSHOT,
  repo: "/r",
  activeId: "main",
  history: ["main", "re"],
  items: [
    primaryInfoOf("/r", "main", { color: 1, order: 0 }, null),
    info("tr", "token-refresh", 1),
    info("re", "readme-en", 2),
  ],
  runtime: {
    main: runtime(),
    tr: runtime({ pendingApprovals: 1 }),
    re: runtime({ running: true }),
  },
};

describe("workspace-model", () => {
  it("레일: 저장소 폴더 작업 공간도 브랜치 이니셜·번호·활성", () => {
    expect(railRowsOf(snapshot).map((row) => [row.info.id, row.initials, row.number, row.active])).toEqual([
      ["main", "MA", 1, true],
      ["tr", "TR", 2, false],
      ["re", "RE", 3, false],
    ]);
  });

  it("두 번째 작업 공간이 생겨야 보임", () => {
    expect(isMultiWorkspace(snapshot)).toBe(true);
    expect(isMultiWorkspace({ ...snapshot, items: [primaryInfoOf("/r", "main", { color: 1, order: 0 }, null)] })).toBe(
      false,
    );
  });

  it("전환기는 최근 사용순", () => {
    expect(switcherRowsOf(snapshot).map((row) => row.info.id)).toEqual(["main", "re", "tr"]);
  });

  it("다른 작업 공간의 주의 수 (자기 자신 제외)", () => {
    expect(othersAttentionOf(snapshot, "main")).toBe(1);
    expect(othersAttentionOf(snapshot, "tr")).toBe(0);
  });

  it("읽기 프로그램 이름", () => {
    const row = railRowsOf(snapshot)[1];
    expect(row && railAriaLabelOf(row, "승인 대기")).toBe("token-refresh, 승인 대기 1건");
    expect(row && railAriaLabelOf({ ...row, info: { ...row.info, note: "API 대기" } }, "승인 대기")).toBe(
      "token-refresh, 승인 대기 1건, 메모: API 대기",
    );
  });

  it("계획 줄: 급한 상태가 없을 때만, 제안이 있고 실행 중이 아니면 레일 점 (목업 24-14)", () => {
    const plan = { goal: "검사 성능 로깅", where: "3/5 perf-*.log 구현", suggestions: 1 };
    const ship = { steps: [], uncommitted: 0, merged: false, changed: [], ports: [], branch: null, plan };
    const idle = { state: { kind: "idle" as const, at: null }, runtime: { ...runtime(), ship } };
    expect(planLineOfRow(idle)?.where).toContain("perf-*.log");
    expect(hasSuggestionOf(idle)).toBe(true);
    const approval = { ...idle, state: { kind: "approval" as const, count: 1, since: null } };
    expect(planLineOfRow(approval)).toBeNull();
    const quiet = { ...idle, state: { kind: "running" as const, since: 0, quiet: { since: 0, tool: null } } };
    expect(planLineOfRow(quiet)).toBeNull();
    const running = { ...idle, state: { kind: "running" as const, since: 0 } };
    expect(hasSuggestionOf(running)).toBe(false);
    expect(
      hasSuggestionOf({ ...idle, runtime: { ...idle.runtime, ship: { ...ship, plan: { ...plan, suggestions: 0 } } } }),
    ).toBe(false);
  });
});

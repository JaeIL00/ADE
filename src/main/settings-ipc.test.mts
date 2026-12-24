import { describe, expect, it, vi } from "vitest";
import { DEFAULT_REPO_SETTINGS, type WorkspaceInfo } from "#shared/domain/workspace.mts";
import { EMPTY_SNAPSHOT, type WorkspacesSnapshot } from "#shared/domain/workspace-snapshot.mts";
import { ok, err } from "#shared/result.mts";
import { createSettingsHandlers, settingsContextOf } from "./settings-ipc.mts";

const info = (patch: Partial<WorkspaceInfo>): WorkspaceInfo => ({
  id: "main",
  name: "main",
  path: "/r/my-app",
  branch: "main",
  base: null,
  color: 1,
  isPrimary: true,
  archived: false,
  archivedAt: null,
  deleted: false,
  external: false,
  missing: false,
  branchSwitched: false,
  createdAt: 0,
  lastEnteredAt: null,
  firstPrompt: null,
  note: null,
  summary: null,
  ...patch,
});

const snapshot: WorkspacesSnapshot = {
  ...EMPTY_SNAPSHOT,
  repo: "/r/my-app",
  activeId: "w1",
  items: [info({}), info({ id: "w1", name: "token-refresh", path: "/w/token-refresh", isPrimary: false })],
};

const event = {} as never;

const deps = (target: number | null = 7) => ({
  hub: {
    snapshotOf: vi.fn((windowId: number) => (windowId === 7 ? snapshot : EMPTY_SNAPSHOT)),
    rename: vi.fn(async () => undefined),
    setBase: vi.fn(async () => undefined),
    reveal: vi.fn(),
  },
  registry: {
    settingsOf: vi.fn(() => DEFAULT_REPO_SETTINGS),
    updateSettings: vi.fn(async (_repo: string, patch: object) =>
      "nope" in patch ? err("바꿀 수 없는 저장소 설정 키: nope") : ok({ ...DEFAULT_REPO_SETTINGS, ...patch }),
    ),
  },
  targetWindow: () => target,
  onRepoSettingsChanged: vi.fn(),
});

describe("settingsContextOf (설정 창 대상, 목업 12-E)", () => {
  it("대상 창의 저장소 이름과 지금 작업 공간", () => {
    const context = settingsContextOf(deps().hub, 7);
    expect(context.repo).toEqual({ root: "/r/my-app", name: "my-app" });
    expect(context.workspace?.name).toBe("token-refresh");
  });

  it("Git 저장소가 아니거나 대상 창이 없으면 둘 다 없음", () => {
    expect(settingsContextOf(deps().hub, 8)).toEqual({ repo: null, workspace: null });
    expect(settingsContextOf(deps().hub, null)).toEqual({ repo: null, workspace: null });
  });
});

describe("createSettingsHandlers", () => {
  it("저장소 설정을 바꾸면 모든 창에 알림, 실패하면 알리지 않음", async () => {
    const d = deps();
    const handlers = createSettingsHandlers(d);
    const saved = await handlers["repoSettings.update"](
      { repo: "/r/my-app", patch: { protectedBranches: ["dev"] } },
      event,
    );
    expect(saved.ok && saved.value.protectedBranches).toEqual(["dev"]);
    expect(d.onRepoSettingsChanged).toHaveBeenCalledWith(
      "/r/my-app",
      expect.objectContaining({ protectedBranches: ["dev"] }),
    );
    const failed = await handlers["repoSettings.update"]({ repo: "/r/my-app", patch: { nope: 1 } as never }, event);
    expect(failed.ok).toBe(false);
    expect(d.onRepoSettingsChanged).toHaveBeenCalledTimes(1);
  });

  it("작업 공간 이름·기준은 대상 창에서 바꿈, 대상 창이 없으면 오류", async () => {
    const d = deps();
    await createSettingsHandlers(d)["settings.workspaceUpdate"]({ id: "w1", name: "token", base: "develop" }, event);
    expect(d.hub.rename).toHaveBeenCalledWith(7, "w1", "token");
    expect(d.hub.setBase).toHaveBeenCalledWith(7, "w1", "develop");
    const none = deps(null);
    expect((await createSettingsHandlers(none)["settings.workspaceUpdate"]({ id: "w1", name: "x" }, event)).ok).toBe(
      false,
    );
    expect(none.hub.rename).not.toHaveBeenCalled();
  });
});

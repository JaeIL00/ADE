import { basename } from "node:path";
import type { SettingsContext } from "#shared/domain/config.mts";
import type { RepoSettings } from "#shared/domain/workspace.mts";
import { ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import type { MainHandlers } from "./ipc.mts";
import type { WorkspaceHub } from "./workspace-hub.mts";
import type { WorkspaceRegistry } from "./workspaces.mts";

// 설정 범위 명령 (목업 12-E): 설정 창은 메인 창이 아니므로 "마지막으로 설정을 연 메인 창"을 대상으로 씀

export type SettingsCommand =
  | "settings.context"
  | "settings.workspaceUpdate"
  | "settings.workspaceReveal"
  | "repoSettings.get"
  | "repoSettings.update";

type SettingsIpcDeps = {
  readonly hub: Pick<WorkspaceHub, "snapshotOf" | "rename" | "setBase" | "reveal">;
  readonly registry: Pick<WorkspaceRegistry, "settingsOf" | "updateSettings">;
  // 대상 메인 창 (없으면 null)
  readonly targetWindow: () => number | null;
  // 저장소 설정이 바뀜 (모든 창에 알림)
  readonly onRepoSettingsChanged: (repo: string, settings: RepoSettings) => void;
};

/**
 * 대상 창의 저장소·지금 작업 공간
 */
export const settingsContextOf = (hub: Pick<WorkspaceHub, "snapshotOf">, windowId: number | null): SettingsContext => {
  const snapshot = windowId === null ? null : hub.snapshotOf(windowId);
  const repo = snapshot?.repo ?? null;
  return {
    repo: repo ? { root: repo, name: basename(repo) } : null,
    workspace: repo ? (snapshot?.items.find((item) => item.id === snapshot.activeId) ?? null) : null,
  };
};

/**
 * 설정 범위 명령 핸들러
 */
export const createSettingsHandlers = ({
  hub,
  registry,
  targetWindow,
  onRepoSettingsChanged,
}: SettingsIpcDeps): Pick<MainHandlers, SettingsCommand> => ({
  "settings.context": async () => ok(settingsContextOf(hub, targetWindow())),
  "settings.workspaceUpdate": async ({ id, name, base }) => {
    // 이름·기준은 레일 메뉴와 같은 경로 (저장 후 그 창의 레일·전환기 갱신)
    const apply = async (windowId: number) => {
      name !== undefined && (await hub.rename(windowId, id, name));
      base !== undefined && (await hub.setBase(windowId, id, base));
      return ok({});
    };
    const windowId = targetWindow();
    return windowId === null
      ? err(ipcError("HANDLER_FAILED", "설정을 연 창이 닫혔습니다. 메인 창에서 다시 여세요."))
      : apply(windowId);
  },
  "settings.workspaceReveal": async ({ id }) => {
    const windowId = targetWindow();
    windowId !== null && hub.reveal(windowId, id);
    return ok({});
  },
  "repoSettings.get": async ({ repo }) => ok(registry.settingsOf(repo)),
  "repoSettings.update": async ({ repo, patch }) => {
    const result = await registry.updateSettings(repo, patch);
    result.ok && onRepoSettingsChanged(repo, result.value);
    return result.ok ? ok(result.value) : err(ipcError("INVALID_INPUT", result.error));
  },
});

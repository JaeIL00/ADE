import type { ShortcutId } from "#shared/shortcuts.mts";
import type { MainWindows } from "./main-windows.mts";
import type { WorkspaceHub } from "./workspace-hub.mts";

// 작업 공간 메뉴 명령 (설계 10장): 이동은 Main이 바로 (어느 화면에 포커스가 있든 같은 결과)

const GOTO: Readonly<Partial<Record<ShortcutId, number>>> = {
  "workspace.goto1": 1,
  "workspace.goto2": 2,
  "workspace.goto3": 3,
  "workspace.goto4": 4,
  "workspace.goto5": 5,
  "workspace.goto6": 6,
  "workspace.goto7": 7,
  "workspace.goto8": 8,
  "workspace.goto9": 9,
};

/**
 * 작업 공간 이동 명령이면 처리
 * @param preferredId - 명령을 받을 창 (메뉴를 누를 때 포커스한 창)
 * @returns 처리했으면 true (나머지는 화면이 처리)
 */
export const workspaceMenuCommand = (
  command: ShortcutId,
  preferredId: number | null,
  windows: MainWindows,
  hub: WorkspaceHub,
): boolean => {
  const windowId = windows.targetId(preferredId);
  const nth = GOTO[command];
  const handled =
    windowId !== null &&
    (nth !== undefined ||
      command === "workspace.next" ||
      command === "workspace.prev" ||
      command === "workspace.nextAttention" ||
      command === "view.workspaces");
  handled &&
    windowId !== null &&
    (nth !== undefined
      ? hub.enterBy(windowId, "nth", nth)
      : command === "workspace.next"
        ? hub.enterBy(windowId, "next")
        : command === "workspace.prev"
          ? hub.enterBy(windowId, "prev")
          : command === "workspace.nextAttention"
            ? hub.enterBy(windowId, "attention")
            : hub.setOverview(windowId, !hub.snapshotOf(windowId).overview));
  return handled;
};

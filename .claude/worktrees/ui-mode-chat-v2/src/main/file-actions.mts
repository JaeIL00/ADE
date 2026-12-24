import { join } from "node:path";
import { realpath } from "node:fs/promises";
import { BrowserWindow, Menu, type MenuItemConstructorOptions, type WebContents } from "electron";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { ContextMenuItem } from "#shared/ipc/main.contract.mts";
import { type IpcError, ipcError } from "#shared/ipc/rpc.mts";
import { type Result, err } from "#shared/result.mts";
import { guardPath } from "../hosts/workspace/path-guard.mts";

// 실제 경로 (없으면 null)
const realOrNull = (path: string): Promise<string | null> => realpath(path).catch(() => null);

/**
 * 프로젝트 기준 경로 → 절대 경로 (FM-06): root가 앱이 연 프로젝트이고 경로가 그 안일 때만
 * @param knownRoots - 최근·설정에 기록된 프로젝트 루트
 * @param guard - 항목 자체를 다루면 guardEntry (휴지통)
 * @returns 검증된 절대 경로 또는 PATH_OUTSIDE_WORKSPACE
 */
export const resolveProjectPath = async (
  knownRoots: readonly string[],
  root: string,
  path: ProjectPath,
  guard: typeof guardPath = guardPath,
): Promise<Result<string, IpcError>> => {
  const [real, known] = await Promise.all([realOrNull(root), Promise.all(knownRoots.map(realOrNull))]);
  return real !== null && known.includes(real)
    ? guard([real], join(real, path))
    : err(ipcError("PATH_OUTSIDE_WORKSPACE", `열린 프로젝트가 아닙니다: ${root}`));
};

// 계약 항목 → Electron 메뉴 항목 (선택하면 id 전달)
const toMenuItem = (item: ContextMenuItem, choose: (id: string) => void): MenuItemConstructorOptions =>
  item.type === "separator"
    ? { type: "separator" }
    : {
        label: item.label,
        enabled: item.enabled ?? true,
        ...(item.accelerator ? { accelerator: item.accelerator, registerAccelerator: false } : {}),
        click: () => choose(item.id),
      };

/**
 * 네이티브 우클릭 메뉴 (D3, ARCH O7): 닫힐 때까지 기다려 고른 항목 id, 취소면 null
 */
export const popupContextMenu = (sender: WebContents, items: readonly ContextMenuItem[]): Promise<string | null> =>
  new Promise((resolve) => {
    // click이 callback(닫힘)보다 늦게 올 수 있어 한 틱 뒤에 결정
    const chosen: { id: string | null } = { id: null };
    const menu = Menu.buildFromTemplate(items.map((item) => toMenuItem(item, (id) => (chosen.id = id))));
    const window = BrowserWindow.fromWebContents(sender);
    menu.popup({
      ...(window ? { window } : {}),
      callback: () => setTimeout(() => resolve(chosen.id), 0),
    });
  });

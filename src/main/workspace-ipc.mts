import type { IpcMainInvokeEvent } from "electron";
import { type IpcError, type IpcResult, ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import type { MainHandlers } from "./ipc.mts";
import { sampleMemory } from "./resources.mts";
import type { WorkspaceHub } from "./workspace-hub.mts";

// 작업 공간 Main 명령 (설계 PARALLEL-WORKTREE-UX): 요청한 화면의 창 기준

export type WorkspaceCommand = Extract<keyof MainHandlers, `workspaces.${string}`>;

const NO_WINDOW: IpcError = ipcError("HANDLER_FAILED", "작업 공간을 쓸 수 있는 창이 아닙니다.");

// 요청한 화면의 창으로 실행 (설정 창 등 메인 창이 아니면 오류)
const inWindow =
  <I, O>(hub: WorkspaceHub, run: (windowId: number, input: I, event: IpcMainInvokeEvent) => Promise<IpcResult<O>>) =>
  async (input: I, event: IpcMainInvokeEvent): Promise<IpcResult<O>> => {
    const windowId = hub.windowOf(event.sender);
    return windowId === null ? err(NO_WINDOW) : run(windowId, input, event);
  };

// 실패 문구 → 오류
const failed = (message: string): IpcError => ipcError("HANDLER_FAILED", message);

/**
 * 작업 공간 명령 핸들러
 * @param detach - 새 창으로 떼어내기 (P4)
 * @param maxRunning - 동시 응답 한도 (설정, 대화 탭 단위)
 */
export const createWorkspaceHandlers = (
  hub: WorkspaceHub,
  detach: (windowId: number, id: string) => Promise<IpcResult<Record<string, never>>>,
  maxRunning: () => number = () => 4,
): Pick<MainHandlers, WorkspaceCommand> => ({
  "workspaces.snapshot": inWindow(hub, async (windowId) => ok(hub.snapshotOf(windowId))),
  "workspaces.enter": inWindow(hub, async (windowId, { id }: { id: string }) =>
    ok({ entered: hub.enter(windowId, id) }),
  ),
  "workspaces.enterBy": inWindow(
    hub,
    async (windowId, { how, n }: { how: "previous" | "next" | "prev" | "nth" | "attention"; n?: number | undefined }) =>
      ok({ id: hub.enterBy(windowId, how, n) }),
  ),
  "workspaces.overview": inWindow(hub, async (windowId, { open }: { open: boolean }) => {
    hub.setOverview(windowId, open);
    return ok({});
  }),
  "workspaces.defaults": inWindow(hub, async (windowId) => ok(await hub.defaults(windowId))),
  "workspaces.checkBranch": inWindow(hub, async (windowId, { branch }: { branch: string }) =>
    ok(await hub.checkBranch(windowId, branch)),
  ),
  "workspaces.create": inWindow(
    hub,
    async (
      windowId,
      {
        fork,
        ...input
      }: Parameters<WorkspaceHub["create"]>[1] & {
        readonly fork?:
          { readonly sessionId: string; readonly carryChanges: boolean; readonly sourceId: string } | undefined;
      },
    ) => {
      const result = hub.create(windowId, input, fork ?? null);
      return result.ok ? ok(result.value) : err(failed(result.error));
    },
  ),
  "workspaces.prepareState": inWindow(hub, async (windowId, { id }: { id: string }) =>
    ok(hub.prepareState(windowId, id)),
  ),
  "workspaces.setup": inWindow(
    hub,
    async (windowId, { id, action }: { id: string; action: "skip" | "retry" | "ignore" }) => {
      hub.setupAction(windowId, id, action);
      return ok({});
    },
  ),
  "workspaces.promptSent": inWindow(hub, async (windowId, { id }: { id: string }) => {
    hub.promptSent(windowId, id);
    return ok({});
  }),
  "workspaces.dismissPrepare": inWindow(hub, async (windowId, { id }: { id: string }) => {
    hub.dismissPrepare(windowId, id);
    return ok({});
  }),
  "workspaces.loss": inWindow(hub, async (windowId, { id }: { id: string }) => ok(await hub.loss(windowId, id))),
  "workspaces.archive": inWindow(
    hub,
    async (windowId, { id, force, summary }: { id: string; force: boolean; summary?: string | undefined }) => {
      const result = await hub.archive(windowId, id, force, summary);
      return result.ok ? ok({}) : err(failed(`보관하지 못했습니다. ${result.error}`));
    },
  ),
  "workspaces.remove": inWindow(hub, async (windowId, { id }: { id: string }) => {
    const result = await hub.remove(windowId, id);
    return result.ok ? ok({}) : err(failed(`삭제하지 못했습니다. ${result.error}`));
  }),
  "workspaces.restore": inWindow(hub, async (windowId, { id }: { id: string }) => {
    const result = await hub.restore(windowId, id);
    return result.ok ? ok({}) : err(failed(`다시 열지 못했습니다. ${result.error}`));
  }),
  "workspaces.rename": inWindow(hub, async (windowId, { id, name }: { id: string; name: string }) => {
    await hub.rename(windowId, id, name);
    return ok({});
  }),
  "workspaces.closeChat": inWindow(hub, async (windowId, { chatId }: { chatId: string }) => {
    hub.closeChat(windowId, chatId);
    return ok({});
  }),
  // 앱 전체 (어느 창에서 물어도 같은 값)
  "workspaces.resources": async () => {
    const counts = hub.chatCounts();
    const memory = await sampleMemory();
    return ok({ ...counts, ...memory, maxRunning: maxRunning() });
  },
  "workspaces.closeIdleChats": async () => {
    hub.closeIdleChats();
    return ok({});
  },
  "workspaces.setNote": inWindow(hub, async (windowId, { id, note }: { id: string; note: string }) => {
    await hub.setNote(windowId, id, note);
    return ok({});
  }),
  "workspaces.reorder": inWindow(hub, async (windowId, { ids }: { ids: string[] }) => {
    await hub.reorder(windowId, ids);
    return ok({});
  }),
  "workspaces.forget": inWindow(hub, async (windowId, { id }: { id: string }) => {
    await hub.forget(windowId, id);
    return ok({});
  }),
  "workspaces.reveal": inWindow(hub, async (windowId, { id }: { id: string }) => {
    hub.reveal(windowId, id);
    return ok({});
  }),
  "workspaces.detach": inWindow(hub, async (windowId, { id }: { id: string }) => detach(windowId, id)),
  "workspaces.syncBase": inWindow(hub, async (windowId, { id }: { id: string }) => {
    const result = await hub.syncBase(windowId, id);
    return result.ok ? ok(result.value) : err(failed(result.error));
  }),
  "workspaces.mergePreview": inWindow(hub, async (windowId, { id }: { id: string }) => {
    const result = await hub.mergePreview(windowId, id);
    return result.ok ? ok(result.value) : err(failed(result.error));
  }),
  "workspaces.merge": inWindow(hub, async (windowId, { id }: { id: string }) => {
    const result = await hub.merge(windowId, id);
    return result.ok ? ok(result.value) : err(failed(result.error));
  }),
  "workspaces.locate": inWindow(hub, async (windowId, { query, workspaceId }: { query: string; workspaceId: string }) =>
    ok(await hub.locate(windowId, workspaceId, query)),
  ),
  "workspaces.enterAndOpen": inWindow(hub, async (windowId, { id, path }: { id: string; path: string }) =>
    ok({ entered: hub.enterAndOpen(windowId, id, path) }),
  ),
  "workspaces.requestTurn": inWindow(
    hub,
    async (windowId, { force, workspaceId }: { force: boolean; workspaceId: string }) =>
      ok(hub.requestTurn(windowId, workspaceId, force)),
  ),
  "workspaces.cancelTurn": inWindow(hub, async (windowId, { workspaceId }: { workspaceId: string }) => {
    hub.cancelTurn(windowId, workspaceId);
    return ok({});
  }),
  "workspaces.reportShip": async ({ ship, workspaceId }, event) => {
    hub.reportShip(event.sender, workspaceId, ship);
    return ok({});
  },
});

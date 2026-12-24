import { create } from "zustand";
import type { ContextMenuItem } from "#shared/ipc/main.contract.mts";
import { type LossPrompt, archivePrompt, removePrompt } from "#shared/domain/workspace-loss.mts";
import type { WorkspaceInfo } from "#shared/domain/workspace.mts";
import { failureMessage } from "../../lib/error-text.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { useEditorStore } from "../../stores/editor.mts";
import { scopeFor } from "../../stores/scope.mts";
import { recordMerge } from "../plan/plan-close.mts";
import { openSettings } from "../settings/open-settings.mts";
import { enterWorkspace, useWorkspacesStore } from "./use-workspaces.mts";

// 작업 공간 메뉴 동작 (설계 6.5): 레일 우클릭 · 작업 진행 줄 [⋯] · 팔레트가 같은 길로

export type WorkspaceDialog =
  | {
      readonly kind: "confirm";
      readonly action: "archive" | "remove";
      readonly id: string;
      readonly prompt: LossPrompt;
      // 보관할 때 남길 한 줄 (병합된 PR 제목)
      readonly summary?: string | undefined;
    }
  | { readonly kind: "rename"; readonly id: string; readonly name: string }
  | { readonly kind: "note"; readonly id: string; readonly name: string; readonly note: string }
  | { readonly kind: "merge"; readonly id: string; readonly prompt: LossPrompt }
  | null;

type ActionsState = {
  readonly dialog: WorkspaceDialog;
  // 실패 안내 (Toast로 보이고 지움)
  readonly error: string | null;
  // 끝난 동작 안내
  readonly notice: string | null;
};

export const useWorkspaceActions = create<ActionsState>(() => ({ dialog: null, error: null, notice: null }));

const fail = (message: string): void => useWorkspaceActions.setState({ error: message });
const notice = (message: string): void => useWorkspaceActions.setState({ notice: message });
export const closeWorkspaceDialog = (): void => useWorkspaceActions.setState({ dialog: null });

const infoOf = (id: string): WorkspaceInfo | undefined =>
  useWorkspacesStore.getState().snapshot.items.find((item) => item.id === id);

const runningOf = (id: string): boolean => useWorkspacesStore.getState().snapshot.runtime[id]?.status.running ?? false;
// 그 작업 공간 에디터에서 저장하지 않은 파일 수 (폴더를 지우면 함께 사라짐)
const unsavedOf = (id: string): number =>
  useEditorStore
    .of(scopeFor(id))
    .getState()
    .tabs.filter((tab) => tab.dirty).length;

// Main 명령 실행 → 실패면 안내
const invoke = async (
  run: () => Promise<{ ok: boolean; error?: { code: string; message: string } }>,
  action: string,
) => {
  const result = hasAdeBridge() ? await run() : { ok: false };
  !result.ok && result.error && fail(failureMessage(action, result.error as never));
  return result.ok;
};

/**
 * 보관: 잃는 것이 없으면 바로, 있으면 확인 (6.5)
 * @param summary - 보관됨 목록에 남길 한 줄 (병합된 PR 제목)
 */
export const requestArchive = async (id: string, summary?: string): Promise<void> => {
  const info = infoOf(id);
  const loss = hasAdeBridge() ? await window.ade.invoke("workspaces.loss", { id }) : null;
  const prompt = info
    ? archivePrompt(
        info.name,
        loss?.ok && loss.value ? loss.value : { uncommitted: 0, unpushed: 0 },
        runningOf(id),
        unsavedOf(id),
      )
    : null;
  info && prompt
    ? useWorkspaceActions.setState({ dialog: { kind: "confirm", action: "archive", id, prompt, summary } })
    : info && (await archive(id, false, summary));
};

export const archive = async (id: string, force: boolean, summary?: string): Promise<void> => {
  const name = infoOf(id)?.name ?? "";
  const done = await invoke(
    () => window.ade.invoke("workspaces.archive", { id, force, ...(summary ? { summary } : {}) }),
    "보관하지 못했습니다.",
  );
  done && notice(`${name} 작업 공간을 보관함`);
};

// 삭제: 항상 확인 (위험 버튼)
export const requestRemove = async (id: string): Promise<void> => {
  const info = infoOf(id);
  const loss = hasAdeBridge() ? await window.ade.invoke("workspaces.loss", { id }) : null;
  info &&
    useWorkspaceActions.setState({
      dialog: {
        kind: "confirm",
        action: "remove",
        id,
        prompt: removePrompt(
          info.name,
          loss?.ok && loss.value ? loss.value : { uncommitted: 0, unpushed: 0 },
          runningOf(id),
          info.branchSwitched,
          unsavedOf(id),
        ),
      },
    });
};

export const remove = async (id: string): Promise<void> => {
  const name = infoOf(id)?.name ?? "";
  const done = await invoke(() => window.ade.invoke("workspaces.remove", { id }), "삭제하지 못했습니다.");
  done && notice(`${name} 작업 공간을 삭제함`);
};

export const requestRename = (id: string): void => {
  const info = infoOf(id);
  info && useWorkspaceActions.setState({ dialog: { kind: "rename", id, name: info.name } });
};

export const rename = (id: string, name: string): Promise<boolean> =>
  invoke(() => window.ade.invoke("workspaces.rename", { id, name }), "이름을 바꾸지 못했습니다.");

export const requestNote = (id: string): void => {
  const info = infoOf(id);
  info && useWorkspaceActions.setState({ dialog: { kind: "note", id, name: info.name, note: info.note ?? "" } });
};

// 메모 저장 (빈 글이면 지움)
export const saveNote = (id: string, note: string): Promise<boolean> =>
  invoke(() => window.ade.invoke("workspaces.setNote", { id, note }), "메모를 저장하지 못했습니다.");

export const reveal = (id: string): Promise<boolean> =>
  invoke(() => window.ade.invoke("workspaces.reveal", { id }), "Finder에서 열지 못했습니다.");

export const detach = (id: string): Promise<boolean> =>
  invoke(() => window.ade.invoke("workspaces.detach", { id }), "새 창으로 떼어내지 못했습니다.");

// 보관됨 → 다시 열고 들어가기
export const restore = (id: string): Promise<boolean> =>
  invoke(() => window.ade.invoke("workspaces.restore", { id }), "다시 열지 못했습니다.");

// 폴더가 사라진 작업 공간을 목록에서 제거 (6.7)
export const forget = (id: string): Promise<boolean> =>
  invoke(() => window.ade.invoke("workspaces.forget", { id }), "목록에서 제거하지 못했습니다.");

// 기준 반영·병합 (P2): 작업 공간 메뉴에서
export const syncBase = (id: string): Promise<boolean> =>
  invoke(() => window.ade.invoke("workspaces.syncBase", { id }), "기준을 반영하지 못했습니다.").then((done) => {
    done && notice("기준 브랜치를 반영함");
    return done;
  });

export const requestMerge = async (id: string): Promise<void> => {
  const preview = hasAdeBridge() ? await window.ade.invoke("workspaces.mergePreview", { id }) : null;
  const info = infoOf(id);
  !preview?.ok
    ? preview && !preview.ok && fail(failureMessage("병합할 수 없습니다.", preview.error))
    : info &&
      useWorkspaceActions.setState({
        dialog: {
          kind: "merge",
          id,
          prompt: {
            title: `${info.branch ?? info.name}을 ${preview.value.base}에 병합할까요?`,
            description: `커밋 ${preview.value.commits}개, 파일 ${preview.value.files}개`,
            confirm: "병합",
            destructive: false,
          },
        },
      });
};

export const merge = (id: string): Promise<boolean> =>
  invoke(() => window.ade.invoke("workspaces.merge", { id }), "병합하지 못했습니다.").then((done) => {
    done && notice("기준 브랜치에 병합함");
    return done;
  });

// 작업 공간 메뉴의 병합 (병합 시트를 거치지 않음): 병합되면 그 작업 공간의 계획도 원장에 남기고 닫음
// shortcut: 계획 키 폴더를 작업 공간 경로로 봄 — 창이 연 폴더 경로가 다르게 정규화되면 계획을 못 찾고 그대로 둠
export const mergeFromMenu = async (id: string): Promise<void> => {
  const info = infoOf(id);
  const done = await merge(id);
  done &&
    info?.branch &&
    recordMerge({
      root: info.path,
      branch: info.branch,
      pr: null,
      base: info.base,
      head: null,
      bypass: null,
      worktree: !info.isPrimary,
    });
};

type MenuCommand =
  | "enter"
  | "rename"
  | "note"
  | "settings"
  | "reveal"
  | "detach"
  | "syncBase"
  | "merge"
  | "archive"
  | "remove"
  | "forget";

// 작업 공간 설정 (목업 12-17): 설정 창 대상은 창의 지금 작업 공간이라 다른 작업 공간이면 먼저 들어감
const openWorkspaceSettings = (id: string): void => {
  useWorkspacesStore.getState().snapshot.activeId !== id && enterWorkspace(id);
  openSettings(undefined, "workspace");
};

// 메모 메뉴 이름 (있으면 고치기)
const noteLabelOf = (info: WorkspaceInfo): string => (info.note ? "메모 고치기…" : "메모 남기기…");

/**
 * 작업 공간 메뉴 항목 (설계 6.5 · 17-19): 작업 공간에만 있는 동작
 * 저장소 폴더 작업 공간은 git이 지울 수 없는 폴더라 할 수 없는 항목(보관·삭제·떼어내기·이름 바꾸기)을 설명 없이 숨김
 * @param withEnter - 레일 우클릭이면 맨 위에 들어가기
 */
export const workspaceMenuItems = (info: WorkspaceInfo, withEnter: boolean): readonly ContextMenuItem[] =>
  info.isPrimary
    ? [
        ...(withEnter ? [{ type: "item" as const, id: "enter", label: "들어가기" }] : []),
        { type: "item", id: "note", label: noteLabelOf(info) },
        { type: "item", id: "reveal", label: "Finder에서 보기" },
        { type: "item", id: "settings", label: "작업 공간 설정…" },
      ]
    : info.missing
      ? [{ type: "item", id: "forget", label: "목록에서 제거" }]
      : [
          ...(withEnter
            ? [{ type: "item" as const, id: "enter", label: "들어가기" }, { type: "separator" as const }]
            : []),
          { type: "item", id: "syncBase", label: "기준 반영", enabled: info.base !== null },
          { type: "item", id: "merge", label: `${info.base ?? "기준 브랜치"}에 병합…`, enabled: info.base !== null },
          { type: "separator" },
          { type: "item", id: "detach", label: "새 창으로 떼어내기" },
          { type: "item", id: "reveal", label: "Finder에서 보기" },
          { type: "item", id: "rename", label: "이름 바꾸기…" },
          { type: "item", id: "note", label: noteLabelOf(info) },
          { type: "item", id: "settings", label: "작업 공간 설정…" },
          { type: "separator" },
          { type: "item", id: "archive", label: "보관…" },
          { type: "item", id: "remove", label: "삭제…" },
        ];

const RUN: Readonly<Record<MenuCommand, (id: string) => unknown>> = {
  enter: enterWorkspace,
  rename: requestRename,
  note: requestNote,
  settings: openWorkspaceSettings,
  reveal,
  detach,
  syncBase,
  merge: requestMerge,
  archive: requestArchive,
  remove: requestRemove,
  forget,
};

// 메뉴에서 고른 동작 실행
export const runWorkspaceCommand = (command: string, id: string): void =>
  void (RUN[command as MenuCommand] ?? (() => undefined))(id);

/**
 * 네이티브 우클릭 메뉴 (레일 아이콘)
 */
export const popupWorkspaceMenu = (info: WorkspaceInfo, withEnter: boolean): void =>
  void (
    hasAdeBridge() &&
    window.ade
      .invoke("contextMenu.popup", { items: [...workspaceMenuItems(info, withEnter)] })
      .then((result) => result.ok && result.value.id && runWorkspaceCommand(result.value.id, info.id))
  );

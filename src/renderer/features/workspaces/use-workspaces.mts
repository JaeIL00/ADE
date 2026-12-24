import { useEffect } from "react";
import { create } from "zustand";
import { EMPTY_SNAPSHOT, type WorkspacesSnapshot } from "#shared/domain/workspace-snapshot.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { useScope } from "../../stores/scope.mts";

// 창의 작업 공간 상태 (Main이 보냄, 창에 하나 — 작업 공간마다의 상태는 범위 스토어)
type WorkspacesState = {
  readonly snapshot: WorkspacesSnapshot;
  // 들어온 시각 (캡슐 0.6초 깜빡임)
  readonly enteredAt: number;
  // 읽기 프로그램 안내 ("token-refresh에 들어감", 한 번만)
  readonly announce: string;
  // 전환기 열림 (캡슐·⌃Tab 공용)
  readonly switcherOpen: boolean;
  // 새 작업 공간 시트 (입력 중이던 프롬프트로 채울 수 있음, 6.2 · 대화에서 분기 6.6)
  readonly sheet: { readonly open: boolean; readonly prompt: string; readonly fork: SheetFork | null };
  // 레일 자리가 있는 들어간 작업 공간 (없으면 레일을 그리지 않음: 시작·준비 화면)
  readonly railSlot: string | null;
};

// 대화에서 분기 (6.6): 이 메시지까지 (null이면 대화 전체) · 분기 지점 글
export type SheetFork = { readonly upToMessageId: string | null; readonly point: string };

export const useWorkspacesStore = create<WorkspacesState>(() => ({
  snapshot: EMPTY_SNAPSHOT,
  enteredAt: 0,
  announce: "",
  switcherOpen: false,
  sheet: { open: false, prompt: "", fork: null },
  railSlot: null,
}));

/**
 * Main 작업 공간 상태 구독 (앱 루트에서 한 번)
 */
export const useWorkspacesSync = (bridged: boolean): void =>
  useEffect(() => {
    const active = { value: true };
    bridged &&
      void window.ade
        .invoke("workspaces.snapshot", {})
        .then((result) => active.value && result.ok && useWorkspacesStore.setState({ snapshot: result.value }));
    const off = bridged
      ? window.ade.onMainEvent((event) =>
          event.type === "workspaces.changed"
            ? useWorkspacesStore.setState({ snapshot: event.snapshot })
            : event.type === "workspaces.entered"
              ? useWorkspacesStore.setState({ enteredAt: Date.now(), announce: `${event.name}에 들어감` })
              : event.type === "menu.command" && event.command === "workspace.new"
                ? openNewWorkspaceSheet("")
                : undefined,
        )
      : undefined;
    return () => {
      active.value = false;
      off?.();
    };
  }, [bridged]);

// 들어가기 (6.0): 즉시·무확인
export const enterWorkspace = (id: string): void =>
  void (hasAdeBridge() && window.ade.invoke("workspaces.enter", { id }));

export const openNewWorkspaceSheet = (prompt: string, fork: SheetFork | null = null): void =>
  useWorkspacesStore.setState({ sheet: { open: true, prompt, fork }, switcherOpen: false });

export const closeNewWorkspaceSheet = (): void =>
  useWorkspacesStore.setState({ sheet: { open: false, prompt: "", fork: null } });

export const setSwitcherOpen = (open: boolean): void => useWorkspacesStore.setState({ switcherOpen: open });

export const setOverview = (open: boolean): void =>
  void (hasAdeBridge() && window.ade.invoke("workspaces.overview", { open }));

/**
 * 이 컴포넌트의 작업 공간에 들어가 있는지 (화면 하나에 작업 공간 여러 개 — 시트·대화상자·팝오버는 들어가 있는 곳에서만)
 */
export const useIsEntered = (): boolean => {
  const id = useScope().id;
  return useWorkspacesStore((state) => state.snapshot.activeId === id);
};

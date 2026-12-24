import { useEffect } from "react";
import { create } from "zustand";
import { Popover, PopoverContent } from "../../components/ui/Popover.tsx";
import { enterWorkspace, setSwitcherOpen, useWorkspacesStore, useIsEntered } from "./use-workspaces.mts";
import { WorkspaceSwitcherList } from "./WorkspaceSwitcher.tsx";
import { isMultiWorkspace, switcherRowsOf } from "./workspace-model.mts";

// ⌃Tab을 누르고 있는 동안 고른 행 (떼면 들어감)
const useHold = create<{ readonly holding: boolean; readonly index: number | null }>(() => ({
  holding: false,
  index: null,
}));

// 빠르게 한 번 누르면 팝오버 없이 직전으로: 이 시간보다 오래 누르고 있을 때만 보임
const HOLD_SHOW_MS = 150;

/**
 * ⌃Tab (설계 4.3·Q15): 한 번 = 직전 작업 공간, 누른 채 Tab = 최근 순으로 다음, 떼면 들어감 (macOS 앱 전환 손버릇)
 */
export const useCtrlTab = (): void =>
  useEffect(() => {
    const timer = { id: 0 as ReturnType<typeof setTimeout> | 0 };
    const onKeyDown = (event: KeyboardEvent): void => {
      const { snapshot } = useWorkspacesStore.getState();
      const rows = switcherRowsOf(snapshot);
      const handles = event.ctrlKey && !event.metaKey && event.code === "Tab" && isMultiWorkspace(snapshot);
      handles && event.preventDefault();
      handles && event.stopPropagation();
      const { holding, index } = useHold.getState();
      const step = event.shiftKey ? -1 : 1;
      const next =
        holding && index !== null ? (index + step + rows.length) % rows.length : step === 1 ? 1 : rows.length - 1;
      handles && useHold.setState({ holding: true, index: Math.min(next, rows.length - 1) });
      handles &&
        !holding &&
        (timer.id = setTimeout(() => useHold.getState().holding && setSwitcherOpen(true), HOLD_SHOW_MS));
      handles && holding && setSwitcherOpen(true);
    };
    const onKeyUp = (event: KeyboardEvent): void => {
      const { holding, index } = useHold.getState();
      const released = holding && (event.key === "Control" || !event.ctrlKey);
      const rows = switcherRowsOf(useWorkspacesStore.getState().snapshot);
      const target = released && index !== null ? rows[index] : undefined;
      released && clearTimeout(timer.id);
      released && useHold.setState({ holding: false, index: null });
      released && setSwitcherOpen(false);
      target && !target.active && enterWorkspace(target.info.id);
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
    };
  }, []);

/**
 * ⌃Tab 작업 공간 전환기 (4.3): 타이틀 바 왼쪽 묶음 아래에 트리거 없이 열림
 * 타이틀 바에서 작업 공간을 고르는 칸은 없음 — 작업 공간 사이는 레일·⌃Tab·⌃n, 브랜치는 브랜치 캡슐로
 * 작업 공간이 하나뿐이면 null
 */
export const WorkspaceSwitcherPopover: React.FC<{ readonly anchor: React.RefObject<HTMLElement | null> }> = ({
  anchor,
}) => {
  const snapshot = useWorkspacesStore((state) => state.snapshot);
  // 전환기는 창에 하나: 들어가 있는 작업 공간에서만 열림
  const entered = useIsEntered();
  const open = useWorkspacesStore((state) => state.switcherOpen) && entered;
  const highlighted = useHold((state) => state.index);
  return isMultiWorkspace(snapshot) ? (
    <Popover open={open} onOpenChange={setSwitcherOpen}>
      <PopoverContent side="bottom" material="solid" anchor={anchor} className="max-w-none">
        <WorkspaceSwitcherList highlighted={highlighted} onDone={() => setSwitcherOpen(false)} />
      </PopoverContent>
    </Popover>
  ) : null;
};

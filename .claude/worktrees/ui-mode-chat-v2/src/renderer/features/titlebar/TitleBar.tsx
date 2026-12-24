import { useRef } from "react";
import { Button } from "../../components/ui/Button.tsx";
import { Kbd } from "../../components/ui/Kbd.tsx";
import { Tooltip } from "../../components/ui/Tooltip.tsx";
import { cn } from "../../lib/cn.mts";
import { type Pane, useLayoutStore } from "../../stores/layout.mts";
import { Icon, type IconConcept } from "../../theme/icons.tsx";
import type { ShortcutId } from "#shared/shortcuts.mts";
import type { GitBranch } from "#shared/domain/git.mts";
import { WorkspaceSwitcherPopover } from "../workspaces/WorkspaceCapsule.tsx";
import { openNewWorkspaceSheet, useWorkspacesStore } from "../workspaces/use-workspaces.mts";
import { isMultiWorkspace } from "../workspaces/workspace-model.mts";
import { ProjectSwitcher, type ProjectSwitcherProps } from "./ProjectSwitcher.tsx";

// 패널 토글 캡슐 그룹 항목 (목업 순서: 사이드 · 하단 · 검토)
const PANEL_TOGGLES: readonly { pane: Pane; icon: IconConcept; label: string; shortcut: ShortcutId }[] = [
  { pane: "side", icon: "panelSide", label: "사이드 패널", shortcut: "view.toggleSide" },
  { pane: "bottom", icon: "panelBottom", label: "하단 패널", shortcut: "view.toggleTerminal" },
  { pane: "review", icon: "panelReview", label: "검토 패널", shortcut: "view.toggleReview" },
];

type TitleBarProps = {
  // 열린 프로젝트 이름 (없으면 시작 화면)
  readonly projectName?: string;
  // 있으면 프로젝트 이름이 전환 팝오버 버튼 (UX 7)
  readonly switcher?: ProjectSwitcherProps;
  readonly onOpenPalette?: () => void;
  // 지금 브랜치 (Git 저장소가 아니면 없음): 새 작업 공간 버튼 표시 조건
  readonly branch?: GitBranch;
};

// 타이틀 바 (DS 10.1, 목업 TitleBar): L1 44px, 구분선 없음, 버튼 외 영역은 창 드래그
export const TitleBar: React.FC<TitleBarProps> = ({ projectName, switcher, onOpenPalette, branch }) => {
  const collapsed = useLayoutStore((state) => state.collapsed);
  const multi = useWorkspacesStore((state) => isMultiWorkspace(state.snapshot));
  const dispatch = useLayoutStore((state) => state.dispatch);
  // ⌃Tab 전환기가 열리는 기준 (프로젝트·브랜치 묶음 아래)
  const left = useRef<HTMLDivElement | null>(null);
  return (
    <header
      data-component="TitleBar"
      className="grid h-bar-lg shrink-0 grid-cols-(--titlebar-cols) items-center gap-4 glass-l1 app-drag"
    >
      {/* 프로젝트 · 브랜치: 지금 어디서 일하는지 (DS 10.1)
          양쪽 칸이 여백과 무관하게 같은 너비(--titlebar-cols)라 검색 필드가 창 가운데에 고정됨 (팔레트도 창 가운데에 열림).
          신호등 여백은 칸 안쪽에 두어야 열 너비가 대칭으로 유지됨 */}
      <div ref={left} className="flex min-w-0 items-center gap-2 pl-traffic">
        {switcher ? (
          <ProjectSwitcher {...switcher} />
        ) : (
          projectName && (
            <span className="flex h-control-md items-center gap-2 px-4 text-callout font-semibold app-no-drag">
              <Icon concept="folder" size={16} />
              {projectName}
            </span>
          )
        )}
        {/* 브랜치 전환은 탐색기 범위 머리에서만 (타이틀 바에는 프로젝트 전환만) */}
        {/* 동시 작업 입구 (설계 6.1): 작업 공간이 하나뿐일 때 — 둘 이상이면 레일의 + 버튼 */}
        {!multi && branch && (
          <Tooltip label="새 작업 공간 — 지금 대화를 멈추지 않고 다른 브랜치에서 동시에" shortcut="workspace.new">
            <Button
              variant="plain"
              size="sm"
              data-component="NewWorkspaceButton"
              onClick={() => openNewWorkspaceSheet("")}
              className="shrink-0 rounded-full px-4 text-callout text-fg-secondary app-no-drag hover:text-fg"
            >
              <Icon concept="workspaceNew" size={12} />
              작업 공간
            </Button>
          </Tooltip>
        )}
        {/* ⌃Tab 작업 공간 전환기 (트리거 없음, 왼쪽 묶음 아래에 열림) */}
        <WorkspaceSwitcherPopover anchor={left} />
      </div>
      <div className="flex min-w-0 justify-center">
        <button
          type="button"
          onClick={onOpenPalette}
          className="flex h-control-md w-sheet max-w-full min-w-0 items-center gap-3 rounded-full bg-hover px-5 text-body text-fg-secondary app-no-drag"
        >
          <span className="min-w-0 truncate">파일, 명령, 대화 검색</span>
          <Kbd shortcut="palette.open" className="ml-auto bg-transparent text-current" />
        </button>
      </div>
      <div className="flex justify-end pr-4">
        <div
          role="group"
          aria-label="패널 표시"
          // 옆 검색 필드와 같은 28px, 사방 2px 여백 → 안쪽 24px 원형 (동심원 14 − 2 = 12, DS 6.1)
          className="flex h-control-md items-stretch rounded-full p-1 glass-l3 app-no-drag"
        >
          {PANEL_TOGGLES.map(({ pane, icon, label, shortcut }) => (
            <Tooltip key={pane} label={label} shortcut={shortcut}>
              <Button
                variant="plain"
                size="sm"
                aria-label={label}
                aria-pressed={!collapsed[pane]}
                onClick={() => dispatch({ type: "toggle", pane })}
                className={cn("h-full rounded-full px-2 text-fg-secondary", !collapsed[pane] && "bg-pressed text-fg")}
              >
                <Icon concept={icon} />
              </Button>
            </Tooltip>
          ))}
        </div>
      </div>
    </header>
  );
};

import { Button } from "../../components/ui/Button.tsx";
import { Kbd } from "../../components/ui/Kbd.tsx";
import { Tooltip } from "../../components/ui/Tooltip.tsx";
import { cn } from "../../lib/cn.mts";
import { type Pane, useLayoutStore } from "../../stores/layout.mts";
import { Icon, type IconConcept } from "../../theme/icons.tsx";
import type { ShortcutId } from "#shared/shortcuts.mts";
import type { GitBranch } from "#shared/domain/git.mts";
import { BranchCapsule } from "./BranchCapsule.tsx";
import type { BranchActions } from "../git/use-branch-actions.mts";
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
  // 지금 브랜치 (Git 저장소가 아니면 없음)
  readonly branch?: GitBranch;
  // 브랜치 메뉴 동작 (GT-09) · Claude 작업 중 여부
  readonly branchMenu?: { readonly actions: BranchActions; readonly busy: boolean };
};

// 타이틀 바 (DS 10.1, 목업 TitleBar): L1 44px, 구분선 없음, 버튼 외 영역은 창 드래그
export const TitleBar: React.FC<TitleBarProps> = ({ projectName, switcher, onOpenPalette, branch, branchMenu }) => {
  const collapsed = useLayoutStore((state) => state.collapsed);
  const dispatch = useLayoutStore((state) => state.dispatch);
  return (
    <header
      data-component="TitleBar"
      className="grid h-bar-lg shrink-0 grid-cols-(--titlebar-cols) items-center gap-4 glass-l1 app-drag"
    >
      {/* 프로젝트 · 브랜치: 지금 어디서 일하는지 (DS 10.1)
          양쪽 칸이 여백과 무관하게 같은 너비(--titlebar-cols)라 검색 필드가 창 가운데에 고정됨 (팔레트도 창 가운데에 열림).
          신호등 여백은 칸 안쪽에 두어야 열 너비가 대칭으로 유지됨 */}
      <div className="flex min-w-0 items-center gap-2 pl-traffic">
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
        {branch && branchMenu && <BranchCapsule branch={branch} actions={branchMenu.actions} busy={branchMenu.busy} />}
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

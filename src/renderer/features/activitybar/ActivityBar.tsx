import { Tooltip } from "../../components/ui/Tooltip.tsx";
import { cn } from "../../lib/cn.mts";
import { type Activity, useLayoutStore } from "../../stores/layout.mts";
import { useUsageTabStore } from "../../stores/usage-tab.mts";
import { useScope } from "../../stores/scope.mts";
import { toggleUiMode, usePreviewStore } from "../preview/preview-model.mts";
import { useWorkspacesStore } from "../workspaces/use-workspaces.mts";
import { isMultiWorkspace } from "../workspaces/workspace-model.mts";
import { Icon, type IconConcept } from "../../theme/icons.tsx";
import type { ShortcutId } from "#shared/shortcuts.mts";

const ITEMS: readonly { activity: Activity; icon: IconConcept; label: string; shortcut: ShortcutId }[] = [
  { activity: "explorer", icon: "explorer", label: "탐색기", shortcut: "view.explorer" },
  { activity: "search", icon: "search", label: "코드 검색", shortcut: "view.search" },
  { activity: "git", icon: "git", label: "Git", shortcut: "view.git" },
  { activity: "sessions", icon: "sessions", label: "대화 목록", shortcut: "view.sessions" },
  { activity: "rssh", icon: "rssh", label: "리버스 SSH", shortcut: "view.rssh" },
];

// 액티비티 항목 공통: 36px, 선택 시 액센트 아이콘 + accent-subtle 배경 (목업 ActivityBar)
const itemClass = (active: boolean): string =>
  cn(
    "flex size-control-lg items-center justify-center rounded-md text-fg-secondary transition-colors",
    "hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
    active && "bg-accent-subtle text-accent hover:bg-accent-subtle hover:text-accent window-blur:text-fg-secondary",
  );

// 액티비티별 숫자 배지 (0이면 숨김). 지금 있는 배지(Git 변경 수)는 모두 "정보형"이라 중립색:
// 액센트 채움은 지금 눌러야 하는 행동형(예: 승인 대기)에만 씀 (DS 11.2, 디자인 개선 P2-7)
export type ActivityBadges = Partial<Readonly<Record<Activity, number>>>;

type ActivityBarProps = { readonly onOpenSettings?: () => void; readonly badges?: ActivityBadges };

// 99 초과는 "99+"로 줄여 아이콘을 가리지 않게
const badgeText = (count: number): string => (count > 99 ? "99+" : String(count));

// 액티비티 바 (DS 10.1): L0 44px, 아이콘 20px, 구분선 없음
export const ActivityBar: React.FC<ActivityBarProps> = ({ onOpenSettings, badges }) => {
  const activity = useLayoutStore((state) => state.activity);
  const sideOpen = useLayoutStore((state) => !state.collapsed.side);
  const dispatch = useLayoutStore((state) => state.dispatch);
  const usageActive = useUsageTabStore((state) => state.open && state.active);
  const multiWorkspace = useWorkspacesStore((state) => isMultiWorkspace(state.snapshot));
  const scope = useScope();
  const uiMode = usePreviewStore((state) => state.on);
  return (
    <nav
      data-component="ActivityBar"
      aria-label="액티비티"
      className="flex w-bar-lg shrink-0 flex-col items-center gap-1 py-3"
    >
      {ITEMS.map((item) => {
        const active = sideOpen && item.activity === activity;
        const count = badges?.[item.activity] ?? 0;
        return (
          <Tooltip key={item.activity} label={item.label} shortcut={item.shortcut}>
            <button
              type="button"
              aria-label={count > 0 ? `${item.label} (변경 ${count}개)` : item.label}
              aria-pressed={active}
              onClick={() => dispatch({ type: "activity", activity: item.activity })}
              className={cn(itemClass(active), "relative")}
            >
              <Icon concept={item.icon} size={20} />
              {count > 0 && (
                <span
                  data-component="ActivityBadge"
                  aria-hidden
                  // 아이콘 오른쪽 아래 모서리에 걸쳐 글리프를 덜 가리고, 창 배경색 링으로 아이콘과 분리 (Dock 배지 방식)
                  className="absolute right-0 bottom-0 flex h-6 min-w-6 items-center justify-center rounded-full border border-separator-strong bg-surface-raised px-1 text-caption-2 leading-none font-semibold text-fg-secondary numeric ring-2 ring-window"
                >
                  {badgeText(count)}
                </span>
              )}
            </button>
          </Tooltip>
        );
      })}
      <div className="flex-1" />
      {/* UI 모드 (설계 UI-MODE-PREVIEW 3.1): 프리뷰가 메인. 나가기도 여기·⌘⇧I (Esc로는 나가지 않음, U11) */}
      <Tooltip label="UI 모드" shortcut="view.uiMode">
        <button
          type="button"
          aria-label="UI 모드"
          aria-pressed={uiMode}
          onClick={() => toggleUiMode(scope)}
          className={itemClass(uiMode)}
        >
          <Icon concept="uiMode" size={20} />
        </button>
      </Tooltip>
      {/* 사용량 대시보드 (US-05, 목업 11-08): 사이드 패널이 아닌 검토 패널의 앱 탭이라 아래 묶음에. 다시 누르면 닫음 */}
      <Tooltip label="사용량">
        <button
          type="button"
          aria-label="사용량"
          aria-pressed={usageActive}
          onClick={() => {
            usageActive ? useUsageTabStore.getState().close() : useUsageTabStore.getState().show();
            usageActive || dispatch({ type: "fileOpened" });
          }}
          className={itemClass(usageActive)}
        >
          <Icon concept="usage" size={20} />
        </button>
      </Tooltip>
      {/* 톱니는 앱에 하나 (DS 9.4): 레일이 있으면 톱니는 레일 맨 아래, 여기(층 2)는 다른 글리프로 이 작업 공간 설정 */}
      {multiWorkspace ? (
        <Tooltip label="작업 공간 설정">
          <button type="button" aria-label="작업 공간 설정" onClick={onOpenSettings} className={itemClass(false)}>
            <Icon concept="workspaceSettings" size={20} />
          </button>
        </Tooltip>
      ) : (
        <Tooltip label="설정" shortcut="app.settings">
          <button type="button" aria-label="설정" onClick={onOpenSettings} className={itemClass(false)}>
            <Icon concept="settings" size={20} />
          </button>
        </Tooltip>
      )}
    </nav>
  );
};

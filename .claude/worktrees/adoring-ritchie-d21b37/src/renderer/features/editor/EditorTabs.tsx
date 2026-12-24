import { useEffect, useRef, useState } from "react";
import { cn } from "../../lib/cn.mts";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "../../components/ui/Menu.tsx";
import { tabHintsOf } from "./tab-labels.mts";
import type { EditorTab } from "../../stores/editor.mts";
import { Icon } from "../../theme/icons.tsx";
import { DelayedLoading } from "../../components/ui/DelayedLoading.tsx";
import { FileIcon } from "../explorer/FileIcon.tsx";
import { severityCount, useDiagnosticsStore } from "../../stores/diagnostics.mts";

type EditorTabsProps = {
  readonly tabs: readonly EditorTab[];
  readonly active: string | null;
  readonly onActivate: (key: string) => void;
  readonly onClose: (key: string) => void;
  // 미리보기 탭 두 번 클릭 → 고정
  readonly onPin?: (key: string) => void;
  // 앱 전용 탭 (사용량 대시보드, 목업 11-08): 파일 탭 앞에 하나
  readonly appTab?: {
    readonly label: string;
    readonly active: boolean;
    readonly onActivate: () => void;
    readonly onClose: () => void;
  } | null;
};

const nameOf = (path: string): string => path.split("/").at(-1) ?? path;

// 이보다 빨리 끝난 저장은 스피너 없이 점만 사라짐 (목업 04-15 ②)
const SAVING_SPINNER_DELAY_MS = 300;

// 저장 안 됨 점 (hover하면 닫기 X로 바뀜)
const dirtyDot = <span aria-label="저장 안 됨" className="size-3 rounded-full bg-fg-secondary group-hover:hidden" />;

// diff 탭은 "파일명 (변경)" / "(staged)" / 커밋이면 "(a1b2c3d)"
const labelOf = (tab: EditorTab): string =>
  tab.diff
    ? `${nameOf(tab.path)} (${tab.diff.commit ? tab.diff.commit.shortHash : tab.diff.conflict ? "비교" : tab.diff.staged ? "staged" : "변경"})`
    : nameOf(tab.path);

// 탭 바 넘침 (목업 04 "탭 바 / 넘침"): 넘치는지, 오른쪽에 가려진 탭이 있는지
const useOverflow = (ref: React.RefObject<HTMLDivElement | null>, count: number) => {
  const [state, setState] = useState({ overflowing: false, hiddenRight: false });
  useEffect(() => {
    const el = ref.current;
    const measure = (): void => {
      const overflowing = el !== null && el.scrollWidth > el.clientWidth + 1;
      const hiddenRight = overflowing && el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setState((current) =>
        current.overflowing === overflowing && current.hiddenRight === hiddenRight
          ? current
          : { overflowing, hiddenRight },
      );
    };
    const observer = new ResizeObserver(measure);
    el && observer.observe(el);
    el?.addEventListener("scroll", measure, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      el?.removeEventListener("scroll", measure);
    };
  }, [ref, count]);
  return state;
};

/**
 * 에디터 탭 (DS 11.4): 미저장은 닫기 자리에 점(hover 시 닫기), 충돌은 경고 삼각형, 진단이 있으면 이름 색 + 개수
 */
export const EditorTabs: React.FC<EditorTabsProps> = ({ tabs, active, onActivate, onClose, onPin, appTab }) => {
  // 이름이 같은 탭은 가르는 상위 폴더를 옆에 (VS Code처럼, 겹칠 때만)
  const hints = tabHintsOf(tabs.map((tab) => tab.path));
  // 문제가 있는 파일 탭: 탐색기 행과 같은 색·개수 (diff 탭은 비교라 제외)
  const files = useDiagnosticsStore((state) => state.files);
  const listRef = useRef<HTMLDivElement>(null);
  const { overflowing, hiddenRight } = useOverflow(listRef, tabs.length);
  // 활성 탭은 늘 보이게 (팔레트·대화 링크로 연 파일이 가려진 탭이면 탭 바가 따라감)
  useEffect(() => {
    const tab = active ? listRef.current?.querySelector(`[data-tab-key="${CSS.escape(active)}"]`) : null;
    tab?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, tabs.length]);
  return (
    // 탭 바는 오목한 면, 활성 탭은 콘텐츠와 같은 표면이라 아래 선 없이 이어짐 (DS 11.4·6.2)
    <div data-component="EditorTabs" className="flex h-bar-md shrink-0 items-stretch bg-surface-sunken">
      <div
        ref={listRef}
        role="tablist"
        aria-label="열린 파일"
        data-icon-zone="pointer"
        // 오른쪽에 가려진 탭이 있으면 끝을 40px 흐리게 (더 있다는 신호, 목업 04)
        className={cn("flex min-w-0 flex-1 items-stretch overflow-x-auto", hiddenRight && "mask-fade-end")}
      >
        {appTab && (
          <div
            role="tab"
            aria-selected={appTab.active}
            data-component="AppTab"
            onClick={appTab.onActivate}
            onAuxClick={(event) => event.button === 1 && appTab.onClose()}
            className={cn(
              "group flex shrink-0 cursor-default items-center gap-2 border-r border-separator px-4 text-callout select-none",
              appTab.active ? "bg-surface text-fg" : "text-fg-secondary hover:bg-hover",
            )}
          >
            <Icon concept="usage" size={12} className="text-fg-secondary" />
            {appTab.label}
            <button
              type="button"
              aria-label={`${appTab.label} 닫기`}
              onClick={(event) => {
                event.stopPropagation();
                appTab.onClose();
              }}
              className="hit-area relative flex size-6 shrink-0 items-center justify-center rounded-xs hover:bg-pressed"
            >
              <Icon concept="close" size={12} />
            </button>
          </div>
        )}
        {tabs.map((tab) => {
          // 앱 탭이 앞에 있으면 파일 탭은 선택으로 보이지 않음
          const selected = tab.key === active && !appTab?.active;
          const hint = hints.get(tab.path);
          const name = hint ? `${labelOf(tab)} — ${hint}` : labelOf(tab);
          const errors = tab.diff ? 0 : severityCount(files[tab.path], "error");
          const warnings = tab.diff ? 0 : severityCount(files[tab.path], "warning");
          const problem = errors > 0 ? "error" : warnings > 0 ? "warning" : null;
          return (
            <div
              key={tab.key}
              data-tab-key={tab.key}
              // 탭은 줄어들지 않음 (이름이 최대 폭까지 보이게): 넘치면 가로 스크롤 + 열린 탭 목록
              role="tab"
              aria-selected={selected}
              title={tab.path}
              data-preview={tab.preview || undefined}
              onClick={() => onActivate(tab.key)}
              onDoubleClick={() => tab.preview && onPin?.(tab.key)}
              onAuxClick={(event) => event.button === 1 && onClose(tab.key)}
              className={cn(
                "group flex max-w-(--tab-max) min-w-(--tab-min) shrink-0 cursor-default items-center gap-2 border-r border-separator px-4 text-callout select-none",
                selected ? "bg-surface text-fg" : "text-fg-secondary hover:bg-hover",
              )}
            >
              {tab.conflict && <Icon concept="warning" size={12} className="text-warning" />}
              {/* 파일 종류 아이콘 (목업 04·탐색기와 같은 아이콘, 탭은 16px). diff 탭은 비교 아이콘으로 대신 */}
              {tab.diff ? (
                <Icon concept="diff" size={12} className="text-fg-secondary" />
              ) : (
                <FileIcon quiet name={nameOf(tab.path)} isDir={false} expanded={false} className="size-6" />
              )}
              <span className="flex min-w-0 flex-1 items-baseline gap-1">
                <span
                  // 미리보기 탭은 이탤릭 (VS Code·목업 04): 다음 한 번 클릭이 대체한다는 신호
                  title={tab.preview ? "미리보기 · 두 번 클릭하면 고정" : undefined}
                  className={cn(
                    "truncate",
                    tab.preview && "italic",
                    problem === "error" ? "text-danger" : problem === "warning" ? "text-warning" : undefined,
                  )}
                >
                  {labelOf(tab)}
                </span>
                {hint && <span className="min-w-0 truncate text-caption text-fg-tertiary">{hint}</span>}
                {problem && (
                  <span
                    data-component="TabProblemCount"
                    className={cn(
                      "shrink-0 text-caption font-semibold numeric",
                      problem === "error" ? "text-danger" : "text-warning",
                    )}
                  >
                    <span className="sr-only">{problem === "error" ? "오류 " : "경고 "}</span>
                    {problem === "error" ? errors : warnings}
                  </span>
                )}
              </span>
              <button
                type="button"
                aria-label={`${name} 닫기`}
                onClick={(event) => {
                  event.stopPropagation();
                  onClose(tab.key);
                }}
                className="hit-area relative flex size-6 shrink-0 items-center justify-center rounded-xs hover:bg-pressed"
              >
                {tab.saving ? (
                  // 저장이 300ms를 넘기면 점 대신 스피너 (목업 04-15 ②) — 그 전에는 점 유지 (빠른 저장에 깜빡임 없음)
                  <DelayedLoading delayMs={SAVING_SPINNER_DELAY_MS} fallback={dirtyDot}>
                    <span aria-label="저장 중" className="flex group-hover:hidden">
                      <Icon concept="spinner" size={12} className="animate-spin text-fg-secondary" />
                    </span>
                  </DelayedLoading>
                ) : (
                  tab.dirty && dirtyDot
                )}
                <Icon
                  concept="close"
                  size={12}
                  className={cn((tab.dirty || tab.saving) && "hidden group-hover:block")}
                />
              </button>
            </div>
          );
        })}
      </div>
      {/* 넘칠 때만: 열린 탭 목록 (목업 04 "열린 탭 목록 버튼", Safari·VS Code의 탭 목록) */}
      {overflowing && (
        <Menu>
          <MenuTrigger
            aria-label="열린 탭 목록"
            title="열린 탭 목록"
            className="flex w-(--tab-list-w) shrink-0 items-center justify-center border-l border-separator text-fg-secondary hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent data-popup-open:bg-pressed"
          >
            <Icon concept="dropdown" size={12} />
          </MenuTrigger>
          <MenuContent align="end">
            {tabs.map((tab) => {
              const hint = hints.get(tab.path);
              return (
                <MenuItem
                  key={tab.key}
                  onClick={() => onActivate(tab.key)}
                  className={cn(tab.key === active && "font-semibold")}
                >
                  {hint ? `${labelOf(tab)} — ${hint}` : labelOf(tab)}
                  {tab.dirty ? " ●" : ""}
                </MenuItem>
              );
            })}
          </MenuContent>
        </Menu>
      )}
    </div>
  );
};

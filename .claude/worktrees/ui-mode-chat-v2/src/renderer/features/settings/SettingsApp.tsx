import { useEffect, useState } from "react";
import type { SettingsContext } from "#shared/domain/config.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { Badge } from "../../components/ui/Badge.tsx";
import { TooltipProvider } from "../../components/ui/Tooltip.tsx";
import { cn } from "../../lib/cn.mts";
import { Icon } from "../../theme/icons.tsx";
import { colorVarOf } from "../workspaces/workspace-model.mts";
import { ProjectsSection } from "./ProjectsSection.tsx";
import { TypeScriptSection } from "./TypeScriptSection.tsx";
import { LayoutSection } from "./LayoutSection.tsx";
import {
  SCOPE_LABEL,
  SCOPE_ORDER,
  SCOPE_REACH,
  SETTINGS_SECTIONS,
  type SettingsScope,
  type SettingsSectionId,
  scopeOfSection,
  sectionsOf,
  settingsTargetOf,
} from "./settings-model.mts";
import {
  DefaultsSection,
  GeneralSection,
  GitGlobalSection,
  type SectionProps,
  ShortcutsSection,
  UsageSection,
} from "./SettingsSections.tsx";
import { ClaudeSection } from "./ClaudeSection.tsx";
import { type RepoSectionProps, RepoCommitSection, RepoGitSection, RepoWorkspaceSection } from "./RepoSections.tsx";
import {
  NoTargetNote,
  WorkspaceInfoSection,
  type WorkspaceSectionProps,
  WorkspaceStateSection,
} from "./WorkspaceSections.tsx";
import { SettingsNavigateContext } from "./SettingsParts.tsx";
import { useSettings } from "./use-settings.mts";
import { useRepoSettingsEditor } from "./use-repo-settings.mts";
import { useSettingsContext } from "./use-settings-context.mts";

// 범위마다 항목 화면 (목업 12-E): 항목은 정확히 한 범위에만 있음
type SectionView =
  | { readonly scope: "global"; readonly View: React.FC<SectionProps> }
  | { readonly scope: "repo"; readonly View: React.FC<RepoSectionProps> }
  | { readonly scope: "workspace"; readonly View: React.FC<WorkspaceSectionProps> };

const SECTION_VIEWS: Readonly<Record<SettingsSectionId, SectionView>> = {
  general: { scope: "global", View: GeneralSection },
  claude: { scope: "global", View: ClaudeSection },
  defaults: { scope: "global", View: DefaultsSection },
  layout: { scope: "global", View: LayoutSection },
  gitGlobal: { scope: "global", View: GitGlobalSection },
  usage: { scope: "global", View: UsageSection },
  projects: { scope: "global", View: ProjectsSection },
  typescript: { scope: "global", View: TypeScriptSection },
  shortcuts: { scope: "global", View: ShortcutsSection },
  commit: { scope: "repo", View: RepoCommitSection },
  git: { scope: "repo", View: RepoGitSection },
  workspaceCreate: { scope: "repo", View: RepoWorkspaceSection },
  workspace: { scope: "workspace", View: WorkspaceInfoSection },
  workspaceState: { scope: "workspace", View: WorkspaceStateSection },
};

// 범위를 쓸 수 있는지 (Git 저장소가 아니면 저장소·작업 공간 없음)
const availableIn = (context: SettingsContext, scope: SettingsScope): boolean =>
  scope === "global" || (scope === "repo" ? context.repo !== null : context.workspace !== null);

// 정체성 색 점 (레일·캡슐과 같은 색, 목업 12-17)
const WorkspaceDot: React.FC<{ readonly color: number }> = ({ color }) => (
  <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: colorVarOf(color) }} />
);

/**
 * 설정 창 (M5-04, 목업 12-A·12-E): macOS 설정처럼 사이드바가 창 맨 위까지(신호등 포함), 본문 열 머리에 항목 제목
 * 목록은 범위 머리글로 묶은 한 줄 — 작업 공간(이 브랜치) → 저장소 → 전역. 범위를 바꿔야만 보이는 항목이 없음
 */
export const SettingsApp: React.FC = () => {
  // 바로가기로 연 항목 (#settings/commit · #settings/@repo), 열린 뒤 다른 창이 고르면 그 항목으로
  const [section, setSection] = useState<SettingsSectionId>(
    () => settingsTargetOf(window.location.hash)?.section ?? "general",
  );
  useEffect(
    () =>
      hasAdeBridge()
        ? window.ade.onMainEvent((event) => {
            const next = event.type === "settings.navigate" ? settingsTargetOf(event.section, event.scope) : null;
            next && setSection(next.section);
          })
        : undefined,
    [],
  );
  const settings = useSettings();
  const { context, refresh: refreshContext } = useSettingsContext();
  const repo = useRepoSettingsEditor(context.repo?.root ?? null);
  const current = SETTINGS_SECTIONS.find((item) => item.id === section) ?? SETTINGS_SECTIONS[0];
  const scope = scopeOfSection(section);
  const view = SECTION_VIEWS[section];
  // 창 메뉴·미션 컨트롤에 보이는 이름
  useEffect(() => {
    document.title = `${current?.label ?? "설정"} — 설정`;
  }, [current]);
  const scopes = SCOPE_ORDER.filter((candidate) => availableIn(context, candidate));
  const items = scopes.flatMap((candidate) => sectionsOf(candidate));
  // ↑↓로 목록 안에서 이동 (레일과 같은 규칙)
  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>): void => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    const index = items.findIndex((item) => item.id === section);
    const next = step === 0 ? undefined : items[(index + step + items.length) % items.length];
    next && event.preventDefault();
    next && setSection(next.id);
    next && event.currentTarget.querySelector<HTMLElement>(`[data-settings-item="${next.id}"]`)?.focus();
  };
  return (
    <TooltipProvider>
      <SettingsNavigateContext.Provider value={setSection}>
        <div data-component="SettingsWindow" data-scope={scope} className="flex h-screen">
          <nav
            data-component="SettingsNav"
            aria-label="설정 항목"
            onKeyDown={onKeyDown}
            // 사이드바가 창 맨 위까지: 위 44px은 신호등 자리이자 창 끌기 영역 (DS 10.1)
            className="flex w-(--settings-nav-w) shrink-0 flex-col overflow-y-auto px-4 pt-bar-lg pb-3 app-drag"
          >
            {scopes.map((group) => (
              <div
                key={group}
                role="group"
                aria-label={SCOPE_LABEL[group]}
                // 범위 묶음 사이 12px (머리글이 앞 묶음의 마지막 행에 붙지 않게)
                className="flex flex-col gap-px not-first:mt-stack-md"
              >
                <ScopeHeading scope={group} context={context} />
                {sectionsOf(group).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-settings-item={item.id}
                    aria-current={item.id === section ? "page" : undefined}
                    onClick={() => setSection(item.id)}
                    className={cn(
                      // 설정 목록은 Comfortable 28px 행 (DS 5.5), 사이드바 아이콘 16px
                      "flex h-control-md shrink-0 items-center gap-3 rounded-md px-2 text-left text-body text-fg app-no-drag hover:bg-hover",
                      "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
                      item.id === section && "bg-accent-subtle",
                    )}
                  >
                    <Icon
                      concept={item.icon}
                      size={16}
                      className={item.id === section ? "text-accent" : "text-fg-secondary"}
                    />
                    {item.label}
                  </button>
                ))}
              </div>
            ))}
            {/* Git 저장소가 아니면 저장소·작업 공간 묶음은 숨기고 이유만 (비활성 칸을 세워 두지 않음) */}
            {!context.repo && (
              <p
                data-component="SettingsNoRepoNote"
                className="mt-auto flex gap-1 px-2 pt-stack-md text-callout text-fg-secondary"
              >
                <Icon concept="info" size={12} className="mt-px shrink-0 text-fg-tertiary" />
                Git 저장소를 열면 저장소·작업 공간 설정이 여기에 생깁니다.
              </p>
            )}
          </nav>
          <div className="flex min-w-0 flex-1 flex-col bg-window">
            <header className="flex h-bar-lg shrink-0 items-center px-inset-dialog app-drag">
              <div className="mx-auto flex w-full max-w-settings-pane min-w-0 items-center gap-2 px-inset-card">
                <h1 className="truncate text-title-2 text-fg">{current?.label}</h1>
                <ScopeChip scope={scope} context={context} />
              </div>
            </header>
            <main
              data-component="SettingsPane"
              aria-label={current?.label}
              className="min-h-0 flex-1 overflow-y-auto px-inset-dialog pt-stack-sm pb-inset-dialog"
            >
              <div className="mx-auto flex w-full max-w-settings-pane flex-col gap-stack-xl">
                {view.scope === "global" ? (
                  <view.View {...settings} />
                ) : view.scope === "repo" ? (
                  context.repo ? (
                    <view.View {...repo} />
                  ) : (
                    <NoTargetNote context={context} />
                  )
                ) : context.workspace ? (
                  <view.View
                    workspace={context.workspace}
                    config={settings.config}
                    reload={settings.reload}
                    refreshContext={refreshContext}
                  />
                ) : (
                  <NoTargetNote context={context} />
                )}
              </div>
            </main>
          </div>
        </div>
      </SettingsNavigateContext.Provider>
    </TooltipProvider>
  );
};

// 목록 범위 머리글: 범위 이름 + 대상 (작업 공간은 정체성 색 점)
const ScopeHeading: React.FC<{ readonly scope: SettingsScope; readonly context: SettingsContext }> = ({
  scope,
  context,
}) => (
  <div
    data-component="SettingsScopeHeading"
    className="flex h-bar-sm min-w-0 items-center gap-2 px-2 text-caption text-fg-secondary"
  >
    <span className="shrink-0 font-semibold">{SCOPE_LABEL[scope]}</span>
    {scope === "workspace" && context.workspace && (
      <>
        <WorkspaceDot color={context.workspace.color} />
        <span className="truncate text-fg-tertiary">{context.workspace.name}</span>
      </>
    )}
    {scope === "repo" && context.repo && <span className="truncate text-fg-tertiary">{context.repo.name}</span>}
  </div>
);

// 본문 제목 옆 범위 칩: 지금 고치는 값이 어디까지 적용되는지 (목업 12-15·12-17)
const ScopeChip: React.FC<{ readonly scope: SettingsScope; readonly context: SettingsContext }> = ({
  scope,
  context,
}) => (
  <Badge data-component="SettingsScopeTarget" className="min-w-0 shrink">
    {scope === "workspace" && context.workspace ? (
      <>
        <WorkspaceDot color={context.workspace.color} />
        <span className="truncate">
          {context.workspace.name} · {SCOPE_REACH.workspace}
        </span>
      </>
    ) : scope === "repo" && context.repo ? (
      <>
        <Icon concept="folder" size={12} className="shrink-0 text-fg-tertiary" />
        <span className="truncate">
          {context.repo.name} · {SCOPE_REACH.repo}
        </span>
      </>
    ) : (
      <span className="truncate">{SCOPE_REACH.global}</span>
    )}
  </Badge>
);

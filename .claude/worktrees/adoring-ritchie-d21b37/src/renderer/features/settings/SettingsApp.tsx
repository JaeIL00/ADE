import { useEffect, useState } from "react";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { TooltipProvider } from "../../components/ui/Tooltip.tsx";
import { cn } from "../../lib/cn.mts";
import { Icon } from "../../theme/icons.tsx";
import { ProjectsSection } from "./ProjectsSection.tsx";
import { TypeScriptSection } from "./TypeScriptSection.tsx";
import { LayoutSection } from "./LayoutSection.tsx";
import { SETTINGS_SECTIONS, type SettingsSectionId, sectionOf } from "./settings-model.mts";
import {
  CommitSection,
  DefaultsSection,
  GeneralSection,
  GitSection,
  type SectionProps,
  ShortcutsSection,
  UsageSection,
} from "./SettingsSections.tsx";
import { ClaudeSection } from "./ClaudeSection.tsx";
import { useSettings } from "./use-settings.mts";

const SECTION_VIEWS: Readonly<Record<SettingsSectionId, React.FC<SectionProps>>> = {
  general: GeneralSection,
  claude: ClaudeSection,
  defaults: DefaultsSection,
  commit: CommitSection,
  git: GitSection,
  usage: UsageSection,
  shortcuts: ShortcutsSection,
  projects: ProjectsSection,
  typescript: TypeScriptSection,
  layout: LayoutSection,
};

/**
 * 설정 창 (M5-04, 목업 12-A): 왼쪽 목록(L0 vibrancy) + 오른쪽 그룹형 폼, 변경 즉시 저장
 */
export const SettingsApp: React.FC = () => {
  // 바로가기로 연 항목 (#settings/commit), 열린 뒤 다른 창이 고르면 그 항목으로
  const [section, setSection] = useState<SettingsSectionId>(() => sectionOf(window.location.hash) ?? "general");
  useEffect(
    () =>
      hasAdeBridge()
        ? window.ade.onMainEvent((event) => {
            const next = event.type === "settings.navigate" ? sectionOf(event.section) : null;
            next && setSection(next);
          })
        : undefined,
    [],
  );
  const settings = useSettings();
  const current = SETTINGS_SECTIONS.find((item) => item.id === section) ?? SETTINGS_SECTIONS[0];
  const View = SECTION_VIEWS[section];
  return (
    <TooltipProvider>
      <div data-component="SettingsWindow" className="flex h-screen flex-col">
        <header className="flex h-bar-lg shrink-0 items-center justify-center text-callout font-semibold text-fg app-drag">
          {current?.label}
        </header>
        <div className="flex min-h-0 flex-1">
          <nav
            data-component="SettingsNav"
            aria-label="설정 항목"
            // 행 배경은 정렬선 A − 4px부터, 아이콘은 정렬선 A(12px)에서 시작 (DS 5.6)
            className="flex w-(--settings-nav-w) shrink-0 flex-col gap-px px-4 py-2"
          >
            {SETTINGS_SECTIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-current={item.id === section ? "page" : undefined}
                onClick={() => setSection(item.id)}
                className={cn(
                  // 설정 목록은 Comfortable 28px 행 (DS 5.5), 사이드바 아이콘 16px
                  "flex h-control-md items-center gap-3 rounded-md px-2 text-left text-body text-fg hover:bg-hover",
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
          </nav>
          <main
            data-component="SettingsPane"
            aria-label={current?.label}
            className="flex min-h-0 flex-1 flex-col gap-stack-xl overflow-y-auto bg-surface px-inset-page py-inset-dialog"
          >
            <View {...settings} />
          </main>
        </div>
      </div>
    </TooltipProvider>
  );
};

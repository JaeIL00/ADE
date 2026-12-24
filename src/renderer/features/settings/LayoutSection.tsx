import { cn } from "../../lib/cn.mts";
import { Switch } from "../../components/ui/Switch.tsx";
import { Icon } from "../../theme/icons.tsx";
import { SettingsFootnote, SettingsGroup, SettingsLink, SettingsRow } from "./SettingsParts.tsx";
import type { SectionProps } from "./SettingsSections.tsx";

type Preset = "chat" | "balanced" | "review";

// 프리셋 카드: 이름 · 한 줄 설명 · 미니 도식(사이드·대화·검토의 실제 비율, 1440 창 기준)
const PRESETS: readonly {
  readonly id: Preset;
  readonly label: string;
  readonly detail: string;
  readonly widths: readonly [number, number, number];
}[] = [
  { id: "chat", label: "대화 집중", detail: "검토 패널 접힘", widths: [240, 1156, 0] },
  { id: "balanced", label: "균형", detail: "기본 · 검토 500", widths: [240, 656, 500] },
  { id: "review", label: "검토 집중", detail: "대화 420 · 검토 최대", widths: [240, 420, 736] },
];

// 미니 도식: 사이드(옅게) · 대화 · 검토(액센트 옅게)
const MiniLayout: React.FC<{ readonly widths: readonly [number, number, number] }> = ({ widths }) => {
  const total = widths[0] + widths[1] + widths[2];
  return (
    // 대화 칸이 카드와 같은 흰색이라 테두리로 도식 경계를 그림
    <span
      aria-hidden
      className="flex h-(--preset-diagram-h) w-full gap-px overflow-hidden rounded-xs border border-separator-strong bg-separator-strong"
    >
      <span className="bg-surface-sunken" style={{ width: `${(widths[0] / total) * 100}%` }} />
      <span className="bg-surface-raised" style={{ width: `${(widths[1] / total) * 100}%` }} />
      {widths[2] > 0 && <span className="bg-accent-subtle" style={{ width: `${(widths[2] / total) * 100}%` }} />}
    </span>
  );
};

/**
 * 설정 › 레이아웃 (목업 12-10, LY-03·04·05): 기본 프리셋 · 프로젝트별 기억 · 파일을 열면 검토 펼침. 모든 변경은 즉시 저장
 * 지금 창의 크기 되돌리기는 창마다 달라 보기 메뉴 "레이아웃 초기화"에서
 */
export const LayoutSection: React.FC<SectionProps> = ({ config, update }) => {
  const layout = config.layout;
  const set = (patch: Partial<typeof layout>): void => void update("layout", { ...layout, ...patch });
  return (
    <>
      <section className="flex flex-col gap-stack-sm" aria-label="기본 프리셋">
        <h2 className="px-inset-card section-label">기본 프리셋</h2>
        <div role="radiogroup" aria-label="기본 프리셋" className="grid grid-cols-3 gap-stack-md">
          {PRESETS.map((preset) => {
            const selected = layout.defaultPreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => set({ defaultPreset: preset.id })}
                className={cn(
                  "flex flex-col gap-2 rounded-lg bg-surface-raised p-inset-card text-left elevation-sm focus-visible:outline-2 focus-visible:outline-accent",
                  // 선택 칸은 2px 액센트 링 + 체크 (목업 12-10)
                  selected && "outline-2 outline-accent",
                )}
              >
                <MiniLayout widths={preset.widths} />
                <span className="flex items-center gap-1 text-body text-fg">
                  {preset.label}
                  {selected && <Icon concept="checked" size={12} className="text-accent" />}
                </span>
                <span className="text-caption text-fg-secondary">{preset.detail}</span>
              </button>
            );
          })}
        </div>
        <p className="px-inset-card text-caption text-fg-tertiary">
          새 창·처음 여는 프로젝트에 적용합니다. 프로젝트에 기억된 크기가 있으면 그쪽이 우선합니다. 대화 집중이면
          Claude가 파일을 바꿔도 검토 패널을 열지 않습니다.
        </p>
      </section>
      <SettingsGroup title="패널 크기">
        <SettingsRow label="패널 크기를 프로젝트별로 기억" hint="끄면 늘 기본 프리셋으로 엽니다.">
          <Switch
            label="패널 크기를 프로젝트별로 기억"
            checked={layout.rememberPerProject}
            onCheckedChange={(rememberPerProject) => set({ rememberPerProject })}
          />
        </SettingsRow>
        <SettingsRow label="파일을 열면 검토 패널 펼치기" hint="접혀 있어도 파일·diff를 열면 자동으로 엽니다.">
          <Switch
            label="파일을 열면 검토 패널 펼치기"
            checked={layout.autoOpenReview}
            onCheckedChange={(autoOpenReview) => set({ autoOpenReview })}
          />
        </SettingsRow>
      </SettingsGroup>
      <SettingsFootnote>
        작업 공간마다 기억한 패널 크기가 먼저입니다. 지금 작업 공간의 크기는{" "}
        <SettingsLink to="workspaceState">작업 공간 › 기억된 상태</SettingsLink>나 보기 메뉴 › 레이아웃 초기화로
        되돌립니다.
      </SettingsFootnote>
    </>
  );
};

import { useState } from "react";
import type { Effort, PermissionMode } from "#shared/domain/agent.mts";
import type { AppConfig, UsageNotify } from "#shared/domain/config.mts";
import { SCOPE_NOTE, SHORTCUTS, type ShortcutScope } from "#shared/shortcuts.mts";
import { filterShortcutGroups } from "./shortcut-search.mts";
import { Kbd } from "../../components/ui/Kbd.tsx";
import { Segmented } from "../../components/ui/Segmented.tsx";
import { Select } from "../../components/ui/Select.tsx";
import { Switch } from "../../components/ui/Switch.tsx";
import { ZOOM_STEPS } from "#shared/domain/zoom.mts";
import { DEFAULT_THRESHOLDS } from "#shared/domain/usage.mts";
import { useAppearanceStore } from "../../stores/appearance.mts";
import {
  DEFAULT_PERMISSION_MODES,
  defaultsEffortOf,
  effortLoweredNote,
  type EditableKey,
  type FieldErrors,
  INHERIT_OUTPUT_STYLE,
  modelSelectOptions,
  outputStyleOptions,
  PERMISSION_LABEL,
  linesToList,
  listError,
} from "./settings-model.mts";
import { Button } from "../../components/ui/Button.tsx";
import {
  PercentField,
  SettingsFootnote,
  SettingsGroup,
  SettingsLink,
  SettingsRow,
  TextAreaField,
} from "./SettingsParts.tsx";

export type SectionProps = {
  readonly config: AppConfig;
  readonly errors: Partial<Record<EditableKey, FieldErrors>>;
  readonly update: <K extends EditableKey>(key: K, value: AppConfig[K]) => Promise<void>;
  // 프로젝트 항목을 바꾼 뒤 다시 읽기 (설정 › 프로젝트)
  readonly reload?: () => Promise<void>;
};

const errorOf = (errors: SectionProps["errors"], key: EditableKey, path: string): string | undefined =>
  errors[key]?.[path];

// 일반: 모양 (ST-06, DS 7.3)
export const GeneralSection: React.FC<SectionProps> = ({ config, update }) => {
  const appearance = config.appearance;
  const reducedTransparency = useAppearanceStore((state) => state.reducedTransparency);
  return (
    <>
      <SettingsGroup title="모양">
        <SettingsRow label="테마">
          <Segmented
            size="md"
            label="테마"
            value={appearance.theme}
            onValueChange={(theme) => void update("appearance", { ...appearance, theme })}
            options={[
              { value: "system", label: "시스템" },
              { value: "light", label: "라이트" },
              { value: "dark", label: "다크" },
            ]}
          />
        </SettingsRow>
        {/* 결과를 말하는 한국어 (화면의 다른 선택지와 같은 언어, 시스템 "투명도 줄이기"와 같은 말) */}
        <SettingsRow label="재질 강도" hint="시스템 '투명도 줄이기'가 켜지면 불투명으로 고정됩니다.">
          <Segmented
            size="md"
            label="재질 강도"
            value={reducedTransparency ? "tinted" : appearance.material}
            onValueChange={(material) => void update("appearance", { ...appearance, material })}
            options={[
              { value: "clear", label: "투명", disabled: reducedTransparency },
              { value: "standard", label: "기본", disabled: reducedTransparency },
              { value: "tinted", label: "불투명" },
            ]}
          />
        </SettingsRow>
        <SettingsRow label="강조 색" hint="시스템을 고르면 macOS 강조 색을 따릅니다.">
          <Segmented
            size="md"
            label="강조 색"
            value={appearance.useSystemAccent ? "system" : "claude"}
            onValueChange={(accent) =>
              void update("appearance", { ...appearance, useSystemAccent: accent === "system" })
            }
            options={[
              { value: "system", label: "시스템" },
              { value: "claude", label: "Claude" },
            ]}
          />
        </SettingsRow>
        {/* 글자를 키우려는 사람은 설정부터 찾음: 보기 메뉴 확대(⌘+ ⌘− ⌘0)와 같은 값 */}
        <SettingsRow label="화면 크기" hint="보기 메뉴 ⌘+ · ⌘−와 같습니다.">
          {/* 다섯 단계는 세그먼트로 담기에 많음 (HIG: 2~4개) */}
          <Select
            size="md"
            label="화면 크기"
            value={String(appearance.zoom)}
            onValueChange={(zoom) => void update("appearance", { ...appearance, zoom: Number(zoom) })}
            options={ZOOM_STEPS.map((step) => ({
              value: String(step),
              label: step === 1 ? "100% (기본)" : `${Math.round(step * 100)}%`,
            }))}
          />
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup title="알림">
        <SettingsRow label="승인·질문을 기다릴 때" hint="창이 비활성일 때만 알립니다. Dock 배지는 그대로입니다.">
          <Switch
            label="승인·질문을 기다릴 때 알림"
            checked={config.notifications.approval}
            onCheckedChange={(approval) => void update("notifications", { ...config.notifications, approval })}
          />
        </SettingsRow>
        <SettingsRow label="응답이 끝났을 때" hint="모두 끄려면 macOS 시스템 설정 › 알림에서 끕니다.">
          <Switch
            label="응답이 끝났을 때 알림"
            checked={config.notifications.done}
            onCheckedChange={(done) => void update("notifications", { ...config.notifications, done })}
          />
        </SettingsRow>
      </SettingsGroup>
      {/* 작업 공간 (설계 PARALLEL-WORKTREE-UX 8.1·9장): 범위 이름 "작업 공간"과 겹치지 않게 그룹 이름은 동시 실행 */}
      <SettingsGroup title="동시 실행">
        <SettingsRow label="동시에 응답할 수 있는 작업 공간" hint="넘치면 새 요청은 앞 응답이 끝날 때까지 기다립니다.">
          <Select
            size="md"
            label="동시에 응답할 수 있는 작업 공간"
            value={String(config.workspaces.maxRunning)}
            onValueChange={(value) => void update("workspaces", { ...config.workspaces, maxRunning: Number(value) })}
            options={[1, 2, 3, 4, 5, 6, 7, 8].map((count) => ({ value: String(count), label: `${count}개` }))}
          />
        </SettingsRow>
        <SettingsRow label="다른 작업 공간의 응답이 끝났을 때" hint="끄면 레일에 점으로만 표시합니다.">
          <Switch
            label="다른 작업 공간의 응답이 끝났을 때 앱 안 알림"
            checked={config.workspaces.doneToast}
            onCheckedChange={(doneToast) => void update("workspaces", { ...config.workspaces, doneToast })}
          />
        </SettingsRow>
      </SettingsGroup>
    </>
  );
};

// 새 대화 기본값 (ST-03, CF-06)
export const DefaultsSection: React.FC<SectionProps> = ({ config, errors, update }) => {
  const defaults = config.defaults;
  // 모델에 맞춘 effort (설정 바와 같은 범위 — 고를 수 없는 단계를 고르게 두지 않음)
  const effort = defaultsEffortOf(config.knownModels, defaults.model, defaults.effort);
  // 모델을 바꿔 effort를 낮춘 경우 그 행에 이유 (다음 변경 전까지)
  const [lowered, setLowered] = useState<string | null>(null);
  return (
    <>
      <SettingsGroup title="모델">
        <SettingsRow label="모델" error={errorOf(errors, "defaults", "defaults.model")}>
          <Select
            size="md"
            label="모델"
            value={defaults.model}
            onValueChange={(model) => {
              // 새 모델 범위 밖이면 가장 가까운 하위 단계로 함께 저장 (목업 12-04)
              const next = defaultsEffortOf(config.knownModels, model, defaults.effort);
              setLowered(next.unsupported ? null : effortLoweredNote(defaults.effort, next.value));
              void update("defaults", { ...defaults, model, effort: next.unsupported ? defaults.effort : next.value });
            }}
            options={modelSelectOptions(config.knownModels, defaults.model)}
          />
        </SettingsRow>
        <SettingsRow label="effort" hint={effort.unsupported ? "이 모델은 effort를 쓰지 않습니다." : lowered}>
          <Segmented
            size="md"
            label="effort"
            value={effort.value}
            onValueChange={(next: Effort) => {
              setLowered(null);
              void update("defaults", { ...defaults, effort: next });
            }}
            options={effort.options.map((option) => ({
              ...option,
              disabled: option.disabled || effort.unsupported,
            }))}
          />
        </SettingsRow>
        <SettingsRow label="thinking" hint="새 대화를 thinking을 켠 상태로 시작합니다.">
          <Switch
            label="thinking"
            checked={defaults.thinking}
            onCheckedChange={(thinking) => void update("defaults", { ...defaults, thinking })}
          />
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup title="권한">
        <SettingsRow
          label="권한 모드"
          hint="전체 허용은 기본값으로 지정할 수 없습니다. 대화마다 확인을 거쳐 켭니다."
          error={errorOf(errors, "defaults", "defaults.permissionMode")}
        >
          <Select
            size="md"
            label="권한 모드"
            value={defaults.permissionMode}
            onValueChange={(permissionMode: PermissionMode) => void update("defaults", { ...defaults, permissionMode })}
            options={DEFAULT_PERMISSION_MODES.map((mode) => ({ value: mode, label: PERMISSION_LABEL[mode] }))}
          />
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup title="응답">
        <SettingsRow
          label="출력 스타일"
          hint="새 대화부터 적용됩니다. Claude Code 설정 파일은 바꾸지 않고 이 앱의 대화에만 씁니다."
          error={errorOf(errors, "outputStyle", "outputStyle")}
        >
          <Select
            size="md"
            label="출력 스타일"
            value={config.outputStyle ?? INHERIT_OUTPUT_STYLE}
            onValueChange={(style) => void update("outputStyle", style === INHERIT_OUTPUT_STYLE ? null : style)}
            options={outputStyleOptions(config.knownOutputStyles, config.outputStyle)}
          />
        </SettingsRow>
        <SettingsRow
          label="시스템 프롬프트"
          hint="Claude Code 기본 시스템 프롬프트 뒤에 덧붙입니다. 새 대화부터 적용됩니다."
          error={errorOf(errors, "systemPrompt", "systemPrompt")}
          stacked
        >
          <TextAreaField
            label="시스템 프롬프트"
            prose
            rows={6}
            placeholder="예: 답변은 항상 한국어로, 코드 주석도 한국어로 작성하세요."
            value={config.systemPrompt}
            invalid={errorOf(errors, "systemPrompt", "systemPrompt") !== undefined}
            onCommit={(systemPrompt) => void update("systemPrompt", systemPrompt)}
          />
        </SettingsRow>
      </SettingsGroup>
      {/* 작업 공간이 기억한 마지막 설정이 먼저 (숨은 우선순위를 드러냄) */}
      <SettingsFootnote>
        작업 공간이 마지막 대화 설정을 기억하면 그 값이 먼저입니다.{" "}
        <SettingsLink to="workspaceState">작업 공간 › 기억된 상태</SettingsLink>에서 지웁니다.
      </SettingsFootnote>
    </>
  );
};

// Git (CM-04·PR-01): 커밋 메시지 생성 모델 + Gitea 호스트. 규칙·보호 브랜치는 저장소 설정 (목업 12-E)
export const GitGlobalSection: React.FC<SectionProps> = ({ config, errors, update }) => {
  const commit = config.commitMessage;
  const domainError = listError(errors.gitea ?? null, "gitea.domains");
  return (
    <>
      <SettingsGroup title="커밋 메시지 생성">
        <SettingsRow label="생성 모델" hint="사용량 한도를 덜 쓰는 모델을 권장합니다.">
          <Select
            size="md"
            label="생성 모델"
            value={commit.model}
            onValueChange={(model) => void update("commitMessage", { ...commit, model })}
            options={modelSelectOptions(config.knownModels, commit.model)}
          />
        </SettingsRow>
      </SettingsGroup>
      <SettingsFootnote>
        규칙·Co-Authored-By·커밋 버튼 기본 동작은 저장소마다 <SettingsLink to="commit">저장소 › 커밋</SettingsLink>
        에서 정합니다.
      </SettingsFootnote>
      <SettingsGroup title="Gitea 호스트">
        <SettingsRow
          label="Gitea 도메인"
          hint="원격 URL이 이 도메인이면 Gitea로 판별합니다. 한 줄에 하나씩, 포트도 쓸 수 있습니다."
          error={domainError}
          stacked
        >
          <TextAreaField
            label="Gitea 도메인"
            rows={3}
            placeholder="예: git.example.com"
            value={config.gitea.domains.join("\n")}
            invalid={domainError !== undefined}
            onCommit={(text) => void update("gitea", { ...config.gitea, domains: [...linesToList(text)] })}
          />
        </SettingsRow>
        {/* Git 패널에서 "무시"한 호스트 (목업 16-10): 여기서 되돌림 */}
        {config.gitea.ignored.length > 0 && (
          <SettingsRow label="묻지 않는 호스트" hint={config.gitea.ignored.join(", ")}>
            <Button onClick={() => void update("gitea", { ...config.gitea, ignored: [] })}>다시 묻기</Button>
          </SettingsRow>
        )}
      </SettingsGroup>
    </>
  );
};

// 사용량 경고 기준 (US-02, ST-05): 낮은 두 기준이 상태 바 주의·위험 색, 모든 기준에서 알림
// 한 줄에 숫자 하나씩 쓰는 목록 대신 의미가 있는 두 칸 (설정 파일에 더 둔 기준은 유지)
export const UsageSection: React.FC<SectionProps> = ({ config, errors, update }) => {
  const sorted = config.usage.thresholds.toSorted((a, b) => a - b);
  const warn = sorted[0] ?? DEFAULT_THRESHOLDS[0] ?? 80;
  const danger = sorted[1] ?? DEFAULT_THRESHOLDS[1] ?? 95;
  const extras = sorted.slice(2);
  // 주의가 위험보다 낮아야 두 단계가 생김 (같거나 뒤집히면 저장하지 않고 이유를 보임)
  const [order, setOrder] = useState<string | undefined>(undefined);
  const commit = (next: { readonly warn: number; readonly danger: number }): void => {
    const valid = next.warn < next.danger;
    setOrder(valid ? undefined : "위험 기준은 주의 기준보다 커야 합니다.");
    valid && void update("usage", { ...config.usage, thresholds: [next.warn, next.danger, ...extras] });
  };
  const fieldError = (index: number): string | undefined => errors.usage?.[`usage.thresholds.${index}`];
  const warnError = fieldError(0);
  // 목록 전체 오류(개수 등)는 위험 칸 아래에
  const dangerError = order ?? fieldError(1) ?? errors.usage?.["usage.thresholds"];
  return (
    <>
      <SettingsGroup title="경고 기준">
        <SettingsRow
          label="주의"
          hint="5시간·주간 사용률이 넘으면 상태 바가 주의 색이 되고 알립니다."
          error={warnError}
        >
          <PercentField
            label="주의 기준"
            value={warn}
            invalid={warnError !== undefined}
            onCommit={(value) => commit({ warn: value, danger })}
          />
        </SettingsRow>
        <SettingsRow
          label="위험"
          hint={
            extras.length > 0
              ? `위험 색이 되고 다시 알립니다. 설정 파일의 추가 알림 기준 ${extras.map((value) => `${value}%`).join(", ")}도 씁니다.`
              : "위험 색이 되고 다시 알립니다."
          }
          error={dangerError}
        >
          <PercentField
            label="위험 기준"
            value={danger}
            invalid={dangerError !== undefined}
            onCommit={(value) => commit({ warn, danger: value })}
          />
        </SettingsRow>
      </SettingsGroup>
      {/* 목업 12-06: 알림을 어디로 보낼지 · 위험 기준에서 모델 전환 제안 (한도 도달 배너는 상태라 늘 보임) */}
      <SettingsGroup title="알림">
        <SettingsRow label="알림 방식" hint={USAGE_NOTIFY_HINT[config.usage.notify]}>
          <Segmented
            size="md"
            label="사용량 알림 방식"
            value={config.usage.notify}
            onValueChange={(notify) => void update("usage", { ...config.usage, notify })}
            options={[
              { value: "auto", label: "자동" },
              { value: "inApp", label: "앱 안만" },
              { value: "off", label: "끄기" },
            ]}
          />
        </SettingsRow>
        <SettingsRow
          label="위험 기준에서 모델 전환 제안"
          hint="Opus를 쓰는 중 위험 기준을 넘으면 입력창 위에 Sonnet · medium 전환 버튼을 보여줍니다."
        >
          <Switch
            label="위험 기준에서 모델 전환 제안"
            checked={config.usage.suggestSwitch}
            onCheckedChange={(suggestSwitch) => void update("usage", { ...config.usage, suggestSwitch })}
          />
        </SettingsRow>
      </SettingsGroup>
    </>
  );
};

// 알림 방식별 설명 (고른 값이 무엇을 하는지)
const USAGE_NOTIFY_HINT: Readonly<Record<UsageNotify, string>> = {
  auto: "창이 활성이면 앱 안 토스트, 비활성이면 macOS 알림으로 알립니다.",
  inApp: "앱 안 토스트로만 알립니다. 다른 앱을 쓰는 중이면 돌아와서 봅니다.",
  off: "알리지 않습니다. 상태 바 색과 한도 도달 배너는 그대로 보입니다.",
};

// 단축키 목록 (읽기 전용, DS 14장 단일 원천): 위 검색으로 이름·키(⌘K, cmd+k)·쓰는 곳 찾기
export const ShortcutsSection: React.FC = () => {
  const [query, setQuery] = useState("");
  const groups = filterShortcutGroups(query);
  return (
    <>
      {/* 대화 목록 검색과 같은 필드 */}
      <input
        type="search"
        aria-label="단축키 검색"
        placeholder="이름이나 키로 검색 (예: 커밋, ⌘K, cmd+k)"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        className="h-control-sm w-full rounded-md border border-separator-strong bg-surface-raised px-2 text-callout text-fg placeholder:text-fg-tertiary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent"
      />
      {groups.length === 0 && (
        <p role="status" className="px-inset-card text-callout text-fg-tertiary">
          ‘{query.trim()}’에 맞는 단축키가 없습니다.
        </p>
      )}
      {/* 앱 메뉴와 같은 묶음·순서 (SHORTCUT_GROUPS), 맥락 전용 키는 쓰는 곳을 보조 문구로 */}
      {groups.map((group) => (
        <SettingsGroup key={group.label} title={group.label}>
          {group.ids.map((id) => {
            const scope: ShortcutScope = SHORTCUTS[id].scope;
            const note = SCOPE_NOTE[scope];
            return (
              <SettingsRow key={id} label={SHORTCUTS[id].label} {...(note ? { hint: note } : {})}>
                <Kbd shortcut={id} className="text-callout text-fg-secondary" />
              </SettingsRow>
            );
          })}
        </SettingsGroup>
      ))}
    </>
  );
};

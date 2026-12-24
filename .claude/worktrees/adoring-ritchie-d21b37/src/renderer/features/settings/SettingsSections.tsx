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
import { isBranchPattern } from "#shared/domain/branch.mts";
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
  ALWAYS_PROTECTED,
  branchToAdd,
  linesToList,
  listError,
} from "./settings-model.mts";
import { Button } from "../../components/ui/Button.tsx";
import { CO_AUTHOR_TRAILER } from "../git/git-model.mts";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { Icon } from "../../theme/icons.tsx";
import { PercentField, SettingsGroup, SettingsRow, TextAreaField } from "./SettingsParts.tsx";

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
        <SettingsRow label="강조 색" hint="시스템: macOS 강조 색을 따릅니다.">
          <Segmented
            size="md"
            label="강조 색"
            value={appearance.useSystemAccent ? "system" : "claude"}
            onValueChange={(accent) =>
              void update("appearance", { ...appearance, useSystemAccent: accent === "system" })
            }
            options={[
              { value: "claude", label: "Claude" },
              { value: "system", label: "시스템" },
            ]}
          />
        </SettingsRow>
        {/* 글자를 키우려는 사람은 설정부터 찾음: 보기 메뉴 확대(⌘+ ⌘− ⌘0)와 같은 값 */}
        <SettingsRow label="화면 크기" hint="보기 메뉴 ⌘+ · ⌘−와 같습니다.">
          <Segmented
            size="md"
            label="화면 크기"
            value={String(appearance.zoom)}
            onValueChange={(zoom) => void update("appearance", { ...appearance, zoom: Number(zoom) })}
            options={ZOOM_STEPS.map((step) => ({ value: String(step), label: `${Math.round(step * 100)}%` }))}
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
      </SettingsGroup>
    </>
  );
};

// 커밋 메시지 (ST-04, CM-04)
export const CommitSection: React.FC<SectionProps> = ({ config, errors, update }) => {
  const commit = config.commitMessage;
  return (
    <>
      <SettingsGroup title="생성">
        <SettingsRow label="생성 모델" hint="한도 소모가 적은 모델을 권장합니다.">
          <Select
            size="md"
            label="생성 모델"
            value={commit.model}
            onValueChange={(model) => void update("commitMessage", { ...commit, model })}
            options={modelSelectOptions(config.knownModels, commit.model)}
          />
        </SettingsRow>
      </SettingsGroup>
      {/* Git 패널 커밋 방식 메뉴에만 있던 두 설정 (목업 12-05) — 설정을 찾는 곳에도 같은 값 */}
      <SettingsGroup title="커밋">
        <SettingsRow
          label="Co-Authored-By 줄 추가"
          hint={
            <>
              커밋할 때 메시지 끝에 붙입니다.
              {/* 붙을 줄은 한 덩어리로 다음 줄에 (중간에서 끊기면 정확히 무엇이 붙는지 읽기 어려움) */}
              <code data-component="CoAuthorPreview" className="block font-mono text-code whitespace-nowrap">
                {CO_AUTHOR_TRAILER}
              </code>
            </>
          }
        >
          <Switch
            label="Co-Authored-By 줄 추가"
            checked={commit.coAuthor}
            onCheckedChange={(coAuthor) => void update("commitMessage", { ...commit, coAuthor })}
          />
        </SettingsRow>
        <SettingsRow label="커밋 버튼 기본 동작" hint="⌘⏎는 늘 커밋만 합니다.">
          <Segmented
            size="md"
            label="커밋 버튼 기본 동작"
            value={commit.defaultAction}
            onValueChange={(defaultAction: typeof commit.defaultAction) =>
              void update("commitMessage", { ...commit, defaultAction })
            }
            options={[
              { value: "commit", label: "커밋" },
              { value: "commitPush", label: "커밋 & 푸시" },
            ]}
          />
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup title="규칙 프롬프트">
        <SettingsRow
          label="기본 규칙"
          hint="저장소 커밋에서 규칙을 찾지 못할 때 이 규칙을 씁니다."
          error={errorOf(errors, "commitMessage", "commitMessage.rules")}
          stacked
        >
          <TextAreaField
            label="기본 규칙"
            prose
            value={commit.rules}
            invalid={errorOf(errors, "commitMessage", "commitMessage.rules") !== undefined}
            onCommit={(rules) => void update("commitMessage", { ...commit, rules })}
          />
        </SettingsRow>
      </SettingsGroup>
    </>
  );
};

/**
 * 보호 브랜치 목록 (목업 12-12): main·master는 잠금 행(지울 수 없음), 추가한 것은 행마다 보호 해제, 아래 입력에서 ⏎로 추가
 * 여러 줄 입력이면 항상 보호되는 브랜치가 안 보이고 중복·오타를 저장할 때까지 모름
 */
const ProtectedBranches: React.FC<{
  readonly branches: readonly string[];
  readonly error: string | undefined;
  readonly onChange: (branches: readonly string[]) => void;
}> = ({ branches, error, onChange }) => {
  const [input, setInput] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);
  const add = (): void => {
    const result = branchToAdd(input, branches);
    setInputError(result.error);
    result.name && onChange([...branches, result.name]);
    result.name && setInput("");
  };
  return (
    <div data-component="ProtectedBranches" className="flex flex-col">
      <ul aria-label="보호 브랜치" className="flex flex-col divide-y divide-separator">
        {ALWAYS_PROTECTED.map((name) => (
          <li key={name} className="flex min-h-control-lg items-center gap-2 px-inset-card text-body">
            <Icon concept="protectedBranch" size={12} className="shrink-0 text-warning" />
            <span className="min-w-0 flex-1 truncate font-mono text-code text-fg">{name}</span>
            <span className="text-caption text-fg-tertiary">기본 보호</span>
          </li>
        ))}
        {branches.map((name) => (
          <li key={name} className="group flex min-h-control-lg items-center gap-2 px-inset-card text-body">
            <Icon concept="protectedBranch" size={12} className="shrink-0 text-warning" />
            <span className="min-w-0 flex-1 truncate font-mono text-code text-fg">{name}</span>
            {/* 패턴은 여러 브랜치를 묶음 — 이름 하나와 구분 (목업 12-13) */}
            {isBranchPattern(name) && (
              <span className="text-caption text-fg-tertiary" title="* 는 / 안쪽 한 단계, ** 는 여러 단계와 맞습니다">
                패턴
              </span>
            )}
            {/* 평소 숨김, 행 hover·키보드 포커스에서 드러남 (되돌리려면 다시 추가) */}
            <IconButton
              icon="close"
              label={`${name} 보호 해제`}
              className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
              onClick={() => onChange(branches.filter((branch) => branch !== name))}
            />
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-1 border-t border-separator px-inset-card py-2">
        <div className="flex items-center gap-2">
          <input
            aria-label="보호할 브랜치 추가"
            value={input}
            placeholder="브랜치 이름이나 패턴 (예: develop, release/*) · ⏎로 추가"
            onChange={(event) => {
              setInput(event.target.value);
              setInputError(null);
            }}
            onKeyDown={(event) => {
              const enter = event.key === "Enter" && !event.nativeEvent.isComposing;
              enter && event.preventDefault();
              enter && add();
            }}
            className="h-control-md min-w-0 flex-1 rounded-md border border-separator-strong bg-surface px-4 font-mono text-code text-fg outline-none focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-solid"
          />
          <Button onClick={add} disabled={input.trim() === ""}>
            추가
          </Button>
        </div>
        {(inputError ?? error) && (
          <span role="alert" className="text-caption text-danger">
            {inputError ?? error}
          </span>
        )}
        {/* 문장마다 한 줄 (모노 * 뒤 조사가 다음 줄로 떨어지지 않게 묶음) */}
        <span className="flex flex-col text-caption text-fg-secondary">
          <span>Claude가 보호 브랜치에서 파일을 고치려 하면 승인 카드 위에 경고합니다.</span>
          <span>
            <span className="font-mono">release/*</span>처럼{" "}
            <span className="whitespace-nowrap">
              <span className="font-mono">*</span>로
            </span>{" "}
            여러 브랜치를 한 번에 보호할 수 있습니다.
          </span>
        </span>
      </div>
    </div>
  );
};

// Git · PR: Gitea 도메인 (PR-01), 보호 브랜치 (GT-14)
export const GitSection: React.FC<SectionProps> = ({ config, errors, update }) => {
  const domainError = listError(errors.gitea ?? null, "gitea.domains");
  const branchError = listError(errors.git ?? null, "git.protectedBranches");
  return (
    <>
      <SettingsGroup title="Gitea">
        <SettingsRow
          label="Gitea 도메인"
          hint="원격 URL이 이 도메인이면 Gitea로 판별합니다. 한 줄에 하나, 포트 포함 가능."
          error={domainError}
          stacked
        >
          <TextAreaField
            label="Gitea 도메인"
            rows={3}
            placeholder="git.example.com"
            value={config.gitea.domains.join("\n")}
            invalid={domainError !== undefined}
            onCommit={(text) => void update("gitea", { ...config.gitea, domains: [...linesToList(text)] })}
          />
        </SettingsRow>
        {/* Git 패널에서 "무시"한 호스트 (목업 16-10): 여기서 되돌림 */}
        {config.gitea.ignored.length > 0 && (
          <SettingsRow label="묻지 않는 호스트" hint={config.gitea.ignored.join(", ")}>
            <Button size="sm" onClick={() => void update("gitea", { ...config.gitea, ignored: [] })}>
              다시 묻기
            </Button>
          </SettingsRow>
        )}
      </SettingsGroup>
      <SettingsGroup title="보호 브랜치">
        <ProtectedBranches
          branches={config.git.protectedBranches}
          error={branchError}
          onChange={(protectedBranches) => void update("git", { protectedBranches: [...protectedBranches] })}
        />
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

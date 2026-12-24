import { useState } from "react";
import {
  EFFORTS,
  type Effort,
  type PermissionMode,
  PERMISSION_MODES,
  type SessionRule,
} from "#shared/domain/agent.mts";
import { AlertDialog } from "../../components/ui/AlertDialog.tsx";
import { type ModelOption, findModelOption, modelDisplayName, visibleModels } from "#shared/domain/models.mts";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "../../components/ui/Menu.tsx";
import { cn } from "../../lib/cn.mts";
import {
  type ChatSettings,
  effortOptionsOf,
  modelChangeNotice,
  useChatConfigStore,
} from "../../stores/chat-config.mts";
import { useToast } from "../../components/ui/Toast.tsx";
import { useViewPrefs } from "../../stores/view-prefs.mts";
import { Tooltip } from "../../components/ui/Tooltip.tsx";
import { Icon, type IconConcept } from "../../theme/icons.tsx";
import { PERMISSION_DESCRIPTION, PERMISSION_LABEL } from "../settings/settings-model.mts";
import { useChatStore } from "../../stores/chat.mts";
import { useTurnActions } from "../chat/turn-actions.mts";
import { PONYTAIL_LEVELS, PONYTAIL_LEVEL_HINT, type PonytailLevel } from "#shared/domain/ponytail.mts";
import { usePonytailPrefs } from "../../stores/ponytail-prefs.mts";
import { usePonytailLevelChange, usePonytailView } from "../ponytail/use-ponytail.mts";
import { openSettings } from "../settings/open-settings.mts";

// 권한 모드 아이콘 색 (DS 11.11): Plan 정보 · 기본 중립 · 편집 자동 승인 액센트 · Auto 경고 · 전체 허용은 글자까지 위험
const PERMISSION_TONE: Readonly<Record<PermissionMode, string | undefined>> = {
  plan: "text-info",
  default: undefined,
  acceptEdits: "text-accent",
  auto: "text-warning",
  bypassPermissions: undefined,
};

// 설정 바 선택기는 Small 22px (DS 5.4), 클릭 영역 24px
// 전송 전에 가장 자주 확인하는 값이라 본문 크기(13px)·기본 글자색, 아이콘·꺾쇠만 보조색 (DS 11.11)
const triggerClass = cn(
  // 글은 줄바꿈하지 않음 (좁으면 줄바꿈 대신 thinking 글을 숨김)
  "hit-area relative flex h-control-sm shrink-0 items-center gap-1 rounded-full px-4 text-body whitespace-nowrap text-fg",
  "hover:bg-hover hover:text-fg data-disabled:opacity-40 data-popup-open:bg-hover",
);

// 메뉴가 열린다는 표시 (DS 11.10 목업의 ⌄)
const chevron = <Icon concept="dropdown" size={12} className="text-fg-tertiary" />;

type BarMenuProps<V extends string> = {
  readonly label: string;
  readonly icon: IconConcept;
  readonly value: V;
  readonly display: string;
  readonly options: readonly {
    readonly value: V;
    readonly label: string;
    readonly disabled?: boolean;
    // 두 번째 줄 설명 (권한 모드처럼 이름만으로 차이를 알기 어려울 때)
    readonly description?: string;
  }[];
  readonly onChange: (value: V) => void;
  readonly danger?: boolean;
  // 아이콘 색 (권한 모드별, DS 11.11): 묻지 않고 하는 모드인지 한눈에
  readonly iconTone?: string | undefined;
  // 선택지 아래 덧붙임 (권한 모드 메뉴의 "이 대화에서 항상 허용" 규칙)
  readonly footer?: React.ReactNode;
  // 키로 막 바꾼 값 이름을 캡슐 위에 잠깐 (목업 07-12 ⇧Tab "편집 자동 승인" 1.2초), 없으면 null
  readonly flash?: string | null;
};

// 설정 바 메뉴 하나 (목업 ModelMenu·EffortMenu·PermissionModeMenu)
const BarMenu = <V extends string>({
  label,
  icon,
  value,
  display,
  options,
  onChange,
  danger = false,
  iconTone,
  footer,
  flash = null,
}: BarMenuProps<V>) => (
  <Menu>
    <span className="relative flex">
      <MenuTrigger aria-label={`${label}: ${display}`} className={cn(triggerClass, danger && "text-danger")}>
        <Icon concept={icon} size={12} className={cn(!danger && (iconTone ?? "text-fg-secondary"))} />
        {display}
        {chevron}
      </MenuTrigger>
      {/* 눈은 입력 중인 글에 있어 아래 캡슐 글자만 바뀌면 놓침 — 읽기 프로그램은 ModeAnnouncer가 알리므로 숨김 */}
      {flash && (
        <span
          data-component="ModeFlash"
          aria-hidden
          className={cn(
            "pointer-events-none absolute bottom-full left-0 mb-2 flex items-center gap-2 rounded-md px-4 py-2 text-caption whitespace-nowrap text-fg glass-l3-sm",
            "transition duration-(--duration-fast) ease-standard starting:translate-y-1 starting:opacity-0",
          )}
        >
          <Icon concept={icon} size={12} className={cn(danger ? "text-danger" : (iconTone ?? "text-fg-secondary"))} />
          {flash}
        </span>
      )}
    </span>
    <MenuContent side="top">
      <MenuRadioGroup value={value} onValueChange={(next) => onChange(next as V)}>
        {options.map((option) => (
          <MenuRadioItem
            key={option.value}
            value={option.value}
            disabled={option.disabled ?? false}
            className={option.description ? "h-auto min-h-control-md items-start py-1" : undefined}
          >
            {option.description ? (
              <span className="flex flex-col">
                <span className="font-semibold">{option.label}</span>
                <span className="text-callout text-fg-secondary in-data-highlighted:text-on-accent">
                  {option.description}
                </span>
              </span>
            ) : (
              option.label
            )}
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
      {footer}
    </MenuContent>
  </Menu>
);

// 모델 메뉴 배지 (최신·기본·1M)
const ModelBadge: React.FC<{ readonly children: React.ReactNode }> = ({ children }) => (
  <span className="rounded-xs bg-hover px-1 text-caption text-fg-secondary in-data-highlighted:bg-transparent in-data-highlighted:text-on-accent">
    {children}
  </span>
);

// "이 대화에서 항상 허용" 규칙 (CH-17): 무엇을 묻지 않게 했는지 보고 한 번에 해제
const SessionRules: React.FC<{
  readonly rules: readonly SessionRule[];
  readonly onClear: (() => void) | undefined;
  readonly running: boolean;
}> = ({ rules, onClear, running }) =>
  rules.length === 0 ? null : (
    <>
      <MenuSeparator />
      <div data-component="SessionRules" className="flex flex-col gap-px px-4 py-1 text-caption text-fg-secondary">
        <span className="font-semibold">이 대화에서 항상 허용</span>
        {rules.map((rule) => (
          <span key={`${rule.toolName}:${rule.ruleContent ?? ""}`} className="truncate font-mono">
            {rule.ruleContent ? `${rule.toolName}(${rule.ruleContent})` : rule.toolName}
          </span>
        ))}
      </div>
      {/* 해제는 같은 대화를 다시 시작하므로 응답 중에는 막음 (진행 중인 턴이 끊김) */}
      {onClear && (
        <MenuItem onClick={onClear} disabled={running}>
          {running ? "모두 해제 · 응답이 끝난 뒤" : "모두 해제 (대화는 이어서)"}
        </MenuItem>
      )}
    </>
  );

/**
 * 모델 메뉴 (UX 3): 계열 + 버전 · SDK 설명 2줄, 하단에 현재 모델 전체 ID
 */
const ModelMenu: React.FC<{
  readonly value: string;
  readonly models: readonly ModelOption[];
  readonly current: ModelOption | undefined;
  readonly onChange: (value: string) => void;
}> = ({ value, models, current, onChange }) => {
  const display = current ? modelDisplayName(current) : value;
  const fullId = current?.resolvedModel ?? current?.value ?? value;
  // 최신 배지는 같은 계열에 다른 버전이 함께 있을 때만 (전부 붙으면 소음)
  const hasOlder = (option: ModelOption): boolean =>
    models.some((other) => other.family === option.family && other.version !== option.version);
  return (
    <Menu>
      <MenuTrigger aria-label={`모델: ${display}`} title={fullId} className={triggerClass}>
        <Icon concept="model" size={12} className="text-fg-secondary" />
        <span className="numeric">{display}</span>
        {chevron}
      </MenuTrigger>
      <MenuContent side="top" className="min-w-(--model-menu-w)">
        {/* 설정 값이 별칭("opus")이어도 해당 항목에 체크 */}
        <MenuRadioGroup value={current?.value ?? value} onValueChange={(next) => onChange(next as string)}>
          {models.map((option) => (
            <MenuRadioItem key={option.value} value={option.value} className="h-auto min-h-control-md items-start py-1">
              <span className="flex flex-col">
                <span className="flex items-center gap-2">
                  <span className="font-semibold numeric">{modelDisplayName(option)}</span>
                  <span className="ml-auto flex gap-1">
                    {option.value === "default" && <ModelBadge>기본</ModelBadge>}
                    {option.isLatest && hasOlder(option) && <ModelBadge>최신</ModelBadge>}
                    {option.context1m && <ModelBadge>1M</ModelBadge>}
                  </span>
                </span>
                {option.description && (
                  <span className="text-callout text-fg-secondary in-data-highlighted:text-on-accent">
                    {option.description}
                  </span>
                )}
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
        <MenuSeparator />
        {/* 모델 ID는 위 선택지 라벨과 같은 시작선 */}
        <p className="py-1 pr-4 pl-(--menu-label-inset) font-mono text-caption text-fg-tertiary select-text">
          {fullId}
        </p>
      </MenuContent>
    </Menu>
  );
};

/**
 * ponytail 레벨 캡슐 (목업 18-01·02, PT-06~09): 켜짐일 때만. 세션 전은 시작 레벨(턴 0), 세션 중은 `/ponytail <레벨>` 전송
 */
const PonytailMenu: React.FC = () => {
  const view = usePonytailView();
  const defaultLevel = usePonytailPrefs((state) => state.status?.defaultLevel ?? "full");
  const running = useChatStore((state) => state.running);
  const change = usePonytailLevelChange(useTurnActions()?.sendMessage);
  const note = !view.started
    ? "첫 메시지부터 적용 · 턴을 쓰지 않습니다"
    : running
      ? "응답이 끝나면 /ponytail <레벨>을 보냅니다"
      : "/ponytail <레벨>을 보냅니다 · 짧은 턴 1개";
  return view.on ? (
    <BarMenu<PonytailLevel>
      label="ponytail 레벨"
      icon="ponytail"
      value={view.pending ?? view.level}
      display={view.pending ? `${view.pending} · 대기` : view.level === "off" ? "ponytail off" : view.level}
      iconTone={view.level === "off" ? "text-fg-tertiary" : "text-accent"}
      options={PONYTAIL_LEVELS.map((level) => ({
        value: level,
        label: level,
        description: PONYTAIL_LEVEL_HINT[level],
      }))}
      onChange={(level) => level !== (view.pending ?? view.level) && change(level)}
      footer={
        <>
          <MenuSeparator />
          <p className="px-4 py-1 text-caption text-fg-secondary">{note}</p>
          <MenuItem icon="settings" onClick={() => openSettings("claude")}>
            새 대화 기본: {defaultLevel} · 설정…
          </MenuItem>
        </>
      }
    />
  ) : null;
};

/**
 * 설정 바 (M2-11, CF-01~05): 모델 · effort · thinking · 권한 모드
 * 미지원 effort는 비활성, 전체 허용은 확인 대화상자를 거침 (R3)
 */
type ConfigBarProps = {
  readonly onChange: (patch: Partial<ChatSettings>) => void;
  // ⇧Tab으로 막 바꾼 권한 모드 이름 (잠깐만), 없으면 null
  readonly modeFlash?: string | null;
};

export const ConfigBar: React.FC<ConfigBarProps> = ({ onChange, modeFlash = null }) => {
  const settings = useChatConfigStore((state) => state.settings);
  const chatConfigApi = useChatConfigStore.useApi();
  const models = useChatConfigStore((state) => state.models);
  const hiddenModels = useChatConfigStore((state) => state.hiddenModels);
  const pendingRestart = useChatConfigStore((state) => state.pendingRestart);
  const [confirmBypass, setConfirmBypass] = useState(false);
  const sessionRules = useChatStore((state) => state.sessionRules);
  const running = useChatStore((state) => state.running);
  const toast = useToast();
  const actions = useTurnActions();
  const compact = useViewPrefs((state) => state.chatCompact);
  const setViewPrefs = useViewPrefs((state) => state.set);
  const model = findModelOption(models, settings.model);
  const efforts = model?.efforts ?? EFFORTS;
  return (
    <div data-component="ConfigBar" className="flex flex-wrap items-center gap-2">
      {/* 모델·effort·thinking·권한을 한 캡슐로 묶음 (DS 7.5 툴바 캡슐 그룹) */}
      <div role="group" aria-label="대화 설정" className="flex items-center gap-1 rounded-full bg-surface-sunken p-1">
        <ModelMenu
          value={settings.model}
          models={visibleModels(models, hiddenModels, model?.value)}
          current={model}
          onChange={(value) => {
            // 적용 시점·effort 조정을 알림 (목업 07-09b) — 저장소는 onChange 안에서 바로 바뀜
            const before = chatConfigApi.getState().settings;
            onChange({ model: value });
            const notice = modelChangeNotice(before, chatConfigApi.getState().settings, running, models);
            notice && toast.add(notice);
          }}
        />
        {efforts.length > 0 && settings.effort && (
          <BarMenu<Effort>
            label="effort"
            icon="effort"
            value={settings.effort}
            display={settings.effort}
            // 단계마다 뜻, 지원하지 않는 단계는 이유 (목업 07-10)
            options={effortOptionsOf(efforts, model ? modelDisplayName(model) : settings.model)}
            onChange={(value) => onChange({ effort: value })}
          />
        )}
        {/* 값이 둘뿐이라 메뉴 대신 한 번에 바뀌는 토글 (DS 11.11) */}
        <button
          type="button"
          aria-label="thinking"
          aria-pressed={settings.thinking}
          onClick={() => onChange({ thinking: !settings.thinking })}
          className={cn(triggerClass, !settings.thinking && "text-fg-tertiary")}
        >
          <Icon concept="thinking" size={12} className={cn(settings.thinking && "text-fg-secondary")} />
          {/* 좁은 입력창(대화 최소 폭)에서는 아이콘만 — 켬·끔은 아이콘 색과 눌림 상태로, 읽기 프로그램에는 그대로 */}
          <span data-composer-compact-label>{settings.thinking ? "thinking 켬" : "thinking 끔"}</span>
        </button>
        <BarMenu<PermissionMode>
          label="권한 모드"
          icon={settings.permissionMode === "bypassPermissions" ? "bypassPermissions" : "permissionMode"}
          value={settings.permissionMode}
          display={PERMISSION_LABEL[settings.permissionMode]}
          danger={settings.permissionMode === "bypassPermissions"}
          iconTone={PERMISSION_TONE[settings.permissionMode]}
          flash={modeFlash}
          footer={
            <>
              <SessionRules rules={sessionRules} onClear={actions?.clearSessionRules} running={running} />
              {/* 프로젝트·사용자 설정의 규칙까지 한곳에서 (목업 14-12) */}
              {actions?.openPermissionRules && (
                <>
                  <MenuSeparator />
                  <MenuItem icon="permissionMode" onClick={actions.openPermissionRules}>
                    권한 규칙 관리…
                  </MenuItem>
                </>
              )}
            </>
          }
          options={PERMISSION_MODES.map((mode) => ({
            value: mode,
            label: PERMISSION_LABEL[mode],
            description: PERMISSION_DESCRIPTION[mode],
          }))}
          onChange={(value) =>
            value === "bypassPermissions" ? setConfirmBypass(true) : onChange({ permissionMode: value })
          }
        />
        <PonytailMenu />
      </div>
      {/* 간결히 보기 (백로그 6): 도구·명령 카드를 요약 한 줄로 */}
      <Tooltip label="간결히 보기 · 도구 카드를 요약 한 줄로" shortcut="chat.compactView">
        <button
          type="button"
          aria-label="간결히 보기"
          aria-pressed={compact}
          onClick={() => setViewPrefs({ chatCompact: !compact })}
          className={cn(
            "hit-area relative flex size-control-sm items-center justify-center rounded-full text-fg-secondary hover:bg-hover",
            compact && "bg-accent-subtle text-accent hover:bg-accent-subtle",
          )}
        >
          <Icon concept="compactView" size={12} />
        </button>
      </Tooltip>
      {pendingRestart && <span className="text-caption text-fg-secondary">thinking은 다음 대화부터 적용됩니다</span>}
      <AlertDialog
        open={confirmBypass}
        onOpenChange={setConfirmBypass}
        title="모든 도구를 확인 없이 허용할까요?"
        description="전체 허용 모드에서는 Claude가 파일 삭제·명령 실행을 포함한 모든 도구를 묻지 않고 실행합니다. 이 대화에만 적용됩니다."
        confirmLabel="전체 허용"
        destructive
        onConfirm={() => onChange({ permissionMode: "bypassPermissions" })}
      />
    </div>
  );
};

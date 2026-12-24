import { useEffect, useState } from "react";
import type { AppConfig, ProjectConfigPatch, SettingsContext } from "#shared/domain/config.mts";
import { dateText } from "#shared/domain/time-text.mts";
import type { WorkspaceInfo } from "#shared/domain/workspace.mts";
import { Button } from "../../components/ui/Button.tsx";
import { EmptyState } from "../../components/ui/EmptyState.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { PathText } from "../../components/ui/PathText.tsx";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { EFFORT_LABEL, PERMISSION_LABEL } from "./settings-model.mts";
import { SettingsGroup, SettingsLink, SettingsRow, TextField } from "./SettingsParts.tsx";

// 설정 › 작업 공간 (목업 12-17): 설정을 연 메인 창의 지금 작업 공간(브랜치 폴더)만

export type WorkspaceSectionProps = {
  readonly workspace: WorkspaceInfo;
  readonly config: AppConfig;
  // 프로젝트 항목(project.update)을 바꾼 뒤 다시 읽기
  readonly reload: () => Promise<void>;
  // 이름·기준을 바꾼 뒤 대상 다시 읽기
  readonly refreshContext: () => Promise<void>;
};

const updateProject = async (root: string, patch: ProjectConfigPatch): Promise<boolean> =>
  hasAdeBridge() ? (await window.ade.invoke("project.update", { root, patch })).ok : false;

const updateWorkspace = async (id: string, patch: { name?: string; base?: string }): Promise<boolean> =>
  hasAdeBridge() ? (await window.ade.invoke("settings.workspaceUpdate", { id, ...patch })).ok : false;

// 범위 대상이 없을 때 (Git 저장소가 아니거나 시작 화면)
export const NoTargetNote: React.FC<{ readonly context: SettingsContext }> = ({ context }) => (
  <EmptyState
    component="SettingsNoTarget"
    icon="folder"
    title={context.repo ? "들어가 있는 작업 공간이 없습니다" : "Git 저장소가 아닙니다"}
    description={
      context.repo
        ? "메인 창에서 작업 공간에 들어간 뒤 다시 여세요."
        : "Git 저장소를 연 창에서 설정을 열면 저장소·작업 공간 설정을 고칠 수 있습니다."
    }
  />
);

// 읽기 전용 값 + 복사 (편집할 수 없는 값의 행이라는 것이 보이게)
const CopyValue: React.FC<{ readonly value: string; readonly label: string }> = ({ value, label }) => (
  <>
    <span className="max-w-(--settings-field-w) truncate font-mono text-code text-fg-secondary" title={value}>
      {value}
    </span>
    <IconButton
      icon="copy"
      label={`${label} 복사`}
      onClick={() => hasAdeBridge() && void window.ade.invoke("clipboard.writeText", { text: value })}
    />
  </>
);

/**
 * 정보 (목업 12-17): 이름 · 브랜치 · 기준 브랜치 · 폴더 · 첫 요청
 * 저장소 폴더 작업 공간은 이름·기준을 바꿀 수 없음 (레일 메뉴와 같은 규칙)
 */
export const WorkspaceInfoSection: React.FC<WorkspaceSectionProps> = ({ workspace, refreshContext }) => {
  const [error, setError] = useState<string | null>(null);
  const save = async (patch: { name?: string; base?: string }): Promise<void> => {
    const saved = await updateWorkspace(workspace.id, patch);
    setError(saved ? null : "저장하지 못했습니다. 메인 창에서 작업 공간이 열려 있는지 확인하세요.");
    await refreshContext();
  };
  return (
    <SettingsGroup>
      <SettingsRow
        label="이름"
        hint={
          workspace.isPrimary
            ? "저장소 폴더 작업 공간은 브랜치 이름으로 보입니다."
            : "레일·전환기에 보이는 이름입니다. 브랜치 이름은 바뀌지 않습니다."
        }
        error={error ?? undefined}
      >
        {workspace.isPrimary ? (
          <span className="font-mono text-code text-fg-secondary">{workspace.name}</span>
        ) : (
          <TextField
            label="작업 공간 이름"
            value={workspace.name}
            onCommit={(name) => name.trim() !== "" && void save({ name: name.trim() })}
          />
        )}
      </SettingsRow>
      <SettingsRow label="브랜치">
        <CopyValue label="브랜치 이름" value={workspace.branch ?? "(분리된 HEAD)"} />
      </SettingsRow>
      {!workspace.isPrimary && (
        <SettingsRow label="기준 브랜치" hint="비교·기준 반영·병합할 때 기준으로 씁니다.">
          <TextField
            label="기준 브랜치"
            mono
            value={workspace.base ?? ""}
            placeholder="예: main"
            onCommit={(base) => base.trim() !== "" && void save({ base: base.trim() })}
          />
        </SettingsRow>
      )}
      <SettingsRow label="폴더">
        <PathText path={workspace.path} className="max-w-(--settings-field-w) font-mono text-code text-fg-secondary" />
        <IconButton
          icon="folderOpen"
          label="Finder에서 보기"
          onClick={() => hasAdeBridge() && void window.ade.invoke("settings.workspaceReveal", { id: workspace.id })}
        />
        <IconButton
          icon="copy"
          label="경로 복사"
          onClick={() => hasAdeBridge() && void window.ade.invoke("clipboard.writeText", { text: workspace.path })}
        />
      </SettingsRow>
      {workspace.firstPrompt && (
        <SettingsRow label="첫 요청" stacked>
          <p className="text-callout whitespace-pre-wrap text-fg-secondary">{workspace.firstPrompt}</p>
        </SettingsRow>
      )}
    </SettingsGroup>
  );
};

/**
 * 기억된 상태 (목업 12-17, WS-04·LY-02): 마지막 대화 설정 · 패널 크기 · 신뢰(보기만 — 관리는 전역 › 신뢰한 폴더)
 */
export const WorkspaceStateSection: React.FC<WorkspaceSectionProps> = ({ workspace, config, reload }) => {
  // 날짜 표기 기준 (올해면 연도 생략): 렌더마다 시계를 읽지 않게 열 때 한 번
  const [now] = useState(() => Date.now());
  // 기억은 메인 창에서 바뀜 (앱 설정 알림에 실리지 않음): 이 화면을 열 때·창으로 돌아올 때 다시 읽음
  useEffect(() => {
    void reload();
    const onFocus = (): void => void reload();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [reload]);
  const project = config.projects[workspace.path];
  const lastChat = project?.lastChat ?? null;
  return (
    <SettingsGroup>
      <SettingsRow
        label="마지막 대화 설정"
        hint={
          lastChat ? (
            `${lastChat.model} · ${EFFORT_LABEL[lastChat.effort]} · ${PERMISSION_LABEL[lastChat.permissionMode]}`
          ) : (
            <>
              없음 · 새 대화는 <SettingsLink to="defaults">전역 › 새 대화 기본값</SettingsLink>으로 시작합니다.
            </>
          )
        }
      >
        {/* 지울 값이 없으면 버튼을 세워 두지 않음 */}
        {lastChat && (
          <Button onClick={() => void updateProject(workspace.path, { lastChat: null }).then(reload)}>지우기</Button>
        )}
      </SettingsRow>
      <SettingsRow label="패널 크기" hint="메인 창에서 이 작업 공간의 크기·접힘을 기본값으로 되돌립니다.">
        <Button onClick={() => hasAdeBridge() && void window.ade.invoke("menu.run", { command: "view.resetLayout" })}>
          초기화
        </Button>
      </SettingsRow>
      <SettingsRow
        label="폴더 신뢰"
        hint={
          project?.trusted
            ? project.trustedAt === null
              ? "신뢰함"
              : `${dateText(project.trustedAt, now)}에 신뢰함`
            : "신뢰하지 않음 · hooks·MCP·Claude 설정 파일을 쓰지 않습니다."
        }
      >
        {/* 신뢰는 전역 한 곳에서만 바꿈 (값마다 한 범위) */}
        <SettingsLink to="projects">관리</SettingsLink>
      </SettingsRow>
    </SettingsGroup>
  );
};

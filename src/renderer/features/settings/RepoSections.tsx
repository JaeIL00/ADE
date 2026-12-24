import { useState } from "react";
import type { RepoSettings } from "#shared/domain/workspace.mts";
import { isBranchPattern } from "#shared/domain/branch.mts";
import { Badge } from "../../components/ui/Badge.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { cn } from "../../lib/cn.mts";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { Segmented } from "../../components/ui/Segmented.tsx";
import { Checkbox } from "../../components/ui/Checkbox.tsx";
import { Switch } from "../../components/ui/Switch.tsx";
import { Icon } from "../../theme/icons.tsx";
import { CO_AUTHOR_TRAILER } from "../git/git-model.mts";
import {
  ALWAYS_PROTECTED,
  branchToAdd,
  commandToAdd,
  type FieldErrors,
  linesToList,
  listError,
  type RepoEditableKey,
} from "./settings-model.mts";
import { SettingsGroup, SettingsLink, SettingsRow, TextAreaField, TextField } from "./SettingsParts.tsx";

// 설정 › 저장소 (목업 12-E): 그 저장소의 모든 작업 공간(브랜치)에 적용

export type RepoSectionProps = {
  readonly settings: RepoSettings;
  readonly errors: Partial<Record<RepoEditableKey, FieldErrors>>;
  readonly update: <K extends RepoEditableKey>(key: K, value: RepoSettings[K]) => Promise<void>;
};

const errorOf = (errors: RepoSectionProps["errors"], key: RepoEditableKey, path: string): string | undefined =>
  errors[key]?.[path];

// 커밋 (목업 12-15, ST-04·CM-07): 규칙 · Co-Authored-By · 커밋 버튼 기본 동작. 생성 모델은 전역
export const RepoCommitSection: React.FC<RepoSectionProps> = ({ settings, errors, update }) => {
  const commit = settings.commit;
  const rulesError = errorOf(errors, "commit", "commit.rules");
  return (
    <>
      {/* Git 패널 커밋 방식 메뉴와 같은 값 (목업 12-05) */}
      <SettingsGroup title="커밋할 때">
        <SettingsRow
          label="Co-Authored-By 줄 추가"
          hint={
            <>
              이 저장소에서 커밋할 때 메시지 끝에 붙입니다.
              {/* 붙을 줄은 한 덩어리로 다음 줄에 (중간에서 끊기면 정확히 무엇이 붙는지 읽기 어려움) */}
              <code
                data-component="CoAuthorPreview"
                className={cn("block font-mono text-callout whitespace-nowrap", !commit.coAuthor && "opacity-50")}
              >
                {CO_AUTHOR_TRAILER}
              </code>
            </>
          }
        >
          <Switch
            label="Co-Authored-By 줄 추가"
            checked={commit.coAuthor}
            onCheckedChange={(coAuthor) => void update("commit", { ...commit, coAuthor })}
          />
        </SettingsRow>
        <SettingsRow label="커밋 버튼 기본 동작" hint="⌘⏎는 항상 커밋만 합니다.">
          <Segmented
            size="md"
            label="커밋 버튼 기본 동작"
            value={commit.defaultAction}
            onValueChange={(defaultAction: typeof commit.defaultAction) =>
              void update("commit", { ...commit, defaultAction })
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
          hint={
            <>
              이 저장소 최근 커밋에서 규칙을 찾지 못할 때 씁니다. 생성 모델은{" "}
              <SettingsLink to="gitGlobal">전역 › Git</SettingsLink>에서 고릅니다.
            </>
          }
          error={rulesError}
          stacked
        >
          <TextAreaField
            label="기본 규칙"
            prose
            value={commit.rules}
            invalid={rulesError !== undefined}
            onCommit={(rules) => void update("commit", { ...commit, rules })}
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
          <li key={name} className="flex min-h-control-lg items-center gap-2 px-inset-card py-1 text-body">
            <Icon concept="protectedBranch" size={12} className="shrink-0 text-fg-tertiary" />
            <span className="min-w-0 flex-1 truncate font-mono text-code text-fg">{name}</span>
            <Badge>기본</Badge>
          </li>
        ))}
        {branches.map((name) => (
          <li key={name} className="group flex min-h-control-lg items-center gap-2 px-inset-card py-1 text-body">
            <Icon concept="protectedBranch" size={12} className="shrink-0 text-fg-tertiary" />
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
      <div className="flex flex-col gap-2 border-t border-separator px-inset-card py-3">
        <div className="flex items-center gap-2">
          <input
            aria-label="보호할 브랜치 추가"
            value={input}
            placeholder="예: develop, release/*"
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
        <span className="flex flex-col text-callout text-fg-secondary">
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

/**
 * 검사 명령 (목업 24-15): 감지된 후보는 체크, 직접 쓴 명령은 행마다 지우기. 체크한 순서대로 실행
 * 설정 창에는 package.json scripts를 읽을 길이 없어 candidates는 호출하는 쪽이 줄 때만 보임
 */
const CheckCommands: React.FC<{
  readonly commands: readonly string[];
  readonly candidates: readonly string[];
  readonly error: string | undefined;
  readonly onChange: (commands: readonly string[]) => void;
}> = ({ commands, candidates, error, onChange }) => {
  const [input, setInput] = useState("");
  const custom = commands.filter((command) => !candidates.includes(command));
  const attempt = commandToAdd(input, commands);
  // 통과했을 때만 비움 (막히면 입력을 그대로 둠)
  const add = (): void => {
    attempt.name && onChange([...commands, attempt.name]);
    attempt.name && setInput("");
  };
  return (
    <div data-component="CheckCommands" className="flex flex-col gap-2 px-inset-card py-3">
      <span className="text-callout text-fg-secondary">
        계획의 검증 단계와 Git 패널 [로컬 검증]에서 ADE가 직접 실행할 명령입니다.
      </span>
      {candidates.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-caption text-fg-tertiary">감지된 명령</span>
          {candidates.map((command) => (
            <Checkbox
              key={command}
              checked={commands.includes(command)}
              onCheckedChange={(checked) =>
                onChange(checked ? [...commands, command] : commands.filter((item) => item !== command))
              }
            >
              <span className="font-mono text-code">{command}</span>
            </Checkbox>
          ))}
        </div>
      )}
      {custom.length > 0 && (
        <ul aria-label="직접 추가한 검사 명령" className="flex flex-col divide-y divide-separator">
          {custom.map((command) => (
            <li key={command} className="group flex min-h-control-lg items-center gap-2 py-1 text-body">
              <span className="min-w-0 flex-1 truncate font-mono text-code text-fg">{command}</span>
              <IconButton
                icon="close"
                label={`${command} 지우기`}
                className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                onClick={() => onChange(commands.filter((item) => item !== command))}
              />
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-2">
        <input
          aria-label="검사 명령 직접 입력"
          value={input}
          placeholder="예: npm run typecheck"
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            const enter = event.key === "Enter" && !event.nativeEvent.isComposing;
            enter && event.preventDefault();
            enter && add();
          }}
          className="h-control-md min-w-0 flex-1 rounded-md border border-separator-strong bg-surface px-4 font-mono text-code text-fg outline-none focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-solid"
        />
        <Button onClick={add} disabled={attempt.name === null}>
          추가
        </Button>
      </div>
      {(attempt.error ?? error) && (
        <span role="alert" className="text-caption text-danger">
          {attempt.error ?? error}
        </span>
      )}
      <span className="text-callout text-fg-secondary">
        체크한 명령은 순서대로 실행됩니다. 하나라도 실패하면 검증 실패입니다.
      </span>
    </div>
  );
};

// Git · 리뷰 (목업 12-15, GT-14): 보호 브랜치 · PR 코드 리뷰 스킬 · 검사 명령
export const RepoGitSection: React.FC<RepoSectionProps & { readonly candidates?: readonly string[] }> = ({
  settings,
  errors,
  update,
  candidates = [],
}) => {
  const branchError = listError(errors.protectedBranches ?? null, "protectedBranches");
  const reviewError = listError(errors.reviewSkills ?? null, "reviewSkills");
  return (
    <>
      <SettingsGroup title="보호 브랜치">
        <ProtectedBranches
          branches={settings.protectedBranches}
          error={branchError}
          onChange={(protectedBranches) => void update("protectedBranches", [...protectedBranches])}
        />
      </SettingsGroup>
      {/* Git 패널 [코드 리뷰]·⌥⌘R: 새 대화에서 위에서부터 차례로 한 턴씩 실행 */}
      <SettingsGroup title="PR 코드 리뷰">
        <SettingsRow
          label="리뷰 스킬"
          hint="한 줄에 하나씩. 새 대화에서 위에서부터 차례로 PR 번호와 함께 실행합니다. CI 워크플로우·CODEOWNERS가 바뀐 PR에는 보안 리뷰(security-review)를 자동으로 한 번 더 하고, 모든 PR에 돌리려면 여기에 security-review를 추가하세요."
          error={reviewError}
          stacked
        >
          <TextAreaField
            label="리뷰 스킬"
            rows={3}
            value={settings.reviewSkills.join("\n")}
            placeholder="예: code-review"
            invalid={reviewError !== undefined}
            onCommit={(text) => void update("reviewSkills", [...linesToList(text)])}
          />
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup title="검사 명령">
        <CheckCommands
          commands={settings.checkCommands}
          candidates={candidates}
          error={listError(errors.checkCommands ?? null, "checkCommands")}
          onChange={(checkCommands) => void update("checkCommands", [...checkCommands])}
        />
      </SettingsGroup>
    </>
  );
};

/**
 * 작업 공간 만들기 (목업 12-16, 설계 6.1·Q6·Q7): 새 작업 공간 시트 "고급"의 마지막 선택과 같은 값
 */
export const RepoWorkspaceSection: React.FC<RepoSectionProps> = ({ settings, errors, update }) => {
  const prefixError = errorOf(errors, "branchPrefix", "branchPrefix");
  const copyError = listError(errors.copyFiles ?? null, "copyFiles");
  const scriptError = errorOf(errors, "setupScript", "setupScript");
  return (
    <>
      <SettingsGroup title="만들 때">
        <SettingsRow label="브랜치 접두어" hint="작업 설명에서 만든 브랜치 이름 앞에 붙습니다." error={prefixError}>
          <TextField
            label="브랜치 접두어"
            mono
            value={settings.branchPrefix}
            placeholder="예: claude/"
            invalid={prefixError !== undefined}
            onCommit={(branchPrefix) => void update("branchPrefix", branchPrefix.trim())}
          />
        </SettingsRow>
        <SettingsRow label="만들기 전에 기준 브랜치 최신으로 받기" hint="원격에서 받은 뒤 그 끝에서 시작합니다.">
          <Switch
            label="만들기 전에 기준 브랜치 최신으로 받기"
            checked={settings.fetchBase}
            onCheckedChange={(fetchBase) => void update("fetchBase", fetchBase)}
          />
        </SettingsRow>
        <SettingsRow
          label="복사할 파일"
          hint="저장소 폴더에서 새 작업 공간 폴더로 복사할 파일. 한 줄에 하나, * 와 ? 를 쓸 수 있습니다."
          error={copyError}
          stacked
        >
          <TextAreaField
            label="복사할 파일"
            rows={3}
            placeholder="예: .env*"
            value={settings.copyFiles.join("\n")}
            invalid={copyError !== undefined}
            onCommit={(text) => void update("copyFiles", [...linesToList(text)])}
          />
        </SettingsRow>
        <SettingsRow
          label="설정 스크립트"
          hint="작업 공간 폴더에서 실행합니다. ADE_WORKSPACE_INDEX로 포트를 나눌 수 있습니다."
          error={scriptError}
          stacked
        >
          <TextAreaField
            label="설정 스크립트"
            rows={2}
            placeholder="예: npm ci"
            value={settings.setupScript ?? ""}
            invalid={scriptError !== undefined}
            onCommit={(text) => void update("setupScript", text.trim() === "" ? null : text.trim())}
          />
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup title="기준 브랜치와 합치기">
        <SettingsRow
          label="기준 반영"
          hint="병합은 대화 중 커밋 이력을 바꾸지 않습니다. 재배치(rebase)는 이력을 다시 씁니다."
        >
          <Segmented
            size="md"
            label="기준 반영"
            value={settings.syncMode}
            onValueChange={(syncMode: RepoSettings["syncMode"]) => void update("syncMode", syncMode)}
            options={[
              { value: "merge", label: "병합" },
              { value: "rebase", label: "재배치" },
            ]}
          />
        </SettingsRow>
        <SettingsRow
          label="기준 브랜치에 병합"
          hint="병합 커밋(--no-ff)은 작업 공간의 커밋을 그대로 남기고, 하나로 합치기(squash)는 커밋 하나로 묶습니다."
        >
          <Segmented
            size="md"
            label="기준 브랜치에 병합"
            value={settings.mergeMode}
            onValueChange={(mergeMode: RepoSettings["mergeMode"]) => void update("mergeMode", mergeMode)}
            options={[
              { value: "no-ff", label: "병합 커밋" },
              { value: "squash", label: "하나로 합치기" },
            ]}
          />
        </SettingsRow>
      </SettingsGroup>
    </>
  );
};

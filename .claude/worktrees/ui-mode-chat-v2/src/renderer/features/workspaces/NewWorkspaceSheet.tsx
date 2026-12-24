import { useEffect, useRef, useState } from "react";
import { takenNamesOf } from "#shared/domain/workspace-slug.mts";
import { useScope } from "../../stores/scope.mts";
import { Button } from "../../components/ui/Button.tsx";
import { Checkbox } from "../../components/ui/Checkbox.tsx";
import { Disclosure } from "../../components/ui/Disclosure.tsx";
import { Field, Input } from "../../components/ui/Field.tsx";
import { Select } from "../../components/ui/Select.tsx";
import { Sheet } from "../../components/ui/Sheet.tsx";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { Icon } from "../../theme/icons.tsx";
import { type SheetFork, closeNewWorkspaceSheet, enterWorkspace, useWorkspacesStore } from "./use-workspaces.mts";
import {
  type CheckedBranch,
  branchOf,
  canCreate,
  checkFor,
  isChecking,
  nameFromPrompt,
  nameOfBranch,
  needsGeneratedName,
  sheetProblemOf,
} from "./new-workspace-model.mts";

type Defaults = {
  readonly hasCommits: boolean;
  readonly defaultBase: string;
  readonly branches: readonly string[];
  readonly branchPrefix: string;
  readonly fetchBase: boolean;
  readonly copyFiles: readonly string[];
  readonly copySuggestions: readonly string[];
  readonly setupScript: string | null;
  readonly setupSuggestion: string | null;
  readonly running: number;
};

type NewWorkspaceSheetProps = {
  // 한글 설명 → 영어 이름 (Haiku, 설계 6.1). 못 만들면 null
  readonly suggestName: (text: string) => Promise<string | null>;
  // 지금 대화 설정 요약 ("Opus · 높음") — 새 작업 공간도 이 설정을 따름
  readonly modelSummary: string;
  // 지금 대화를 이 메시지까지 복제 (분기 6.6): 새 세션 id, 못 하면 null
  readonly forkSession: (upToMessageId: string | null) => Promise<string | null>;
};

// 이름 생성 대기 (입력이 멈춘 뒤)
const NAME_DEBOUNCE_MS = 600;
const CHECK_DEBOUNCE_MS = 250;

// 문제 안내 문구 (E2·E3·있는 브랜치)
const problemText = (problem: ReturnType<typeof sheetProblemOf>, usedByName: string | null): string | null =>
  problem === null
    ? null
    : problem.kind === "noCommits"
      ? "커밋이 하나 이상 있어야 작업 공간을 만들 수 있습니다."
      : problem.kind === "invalid"
        ? "브랜치 이름에 쓸 수 없는 문자가 있습니다."
        : problem.kind === "inUse"
          ? `${usedByName ?? "다른 작업 공간"}이 이 브랜치를 쓰고 있습니다.`
          : "이미 있는 브랜치입니다 — 그 브랜치로 작업 공간을 만듭니다.";

// 시트 내용 (열 때마다 새로 그려 초기값을 다시 잡음)
const NewWorkspaceForm: React.FC<
  NewWorkspaceSheetProps & { readonly initialPrompt: string; readonly fork: SheetFork | null }
> = ({ suggestName, modelSummary, forkSession, initialPrompt, fork }) => {
  // 분기 출발점 = 이 작업 공간 (6.6)
  const scope = useScope();
  // 분기: 커밋하지 않은 변경 가져오기 (기본 켬)
  const [carryChanges, setCarryChanges] = useState(true);
  const items = useWorkspacesStore((state) => state.snapshot.items);
  const [defaults, setDefaults] = useState<Defaults | null>(null);
  const [prompt, setPrompt] = useState(initialPrompt);
  // 이름은 설명에서 (분기인데 설명이 없으면 분기 지점 글에서)
  const nameSource = prompt.trim() || fork?.point || "";
  const [generated, setGenerated] = useState<string | null>(null);
  // 사용자가 브랜치를 직접 고쳤으면 설명을 바꿔도 덮지 않음
  const [branchEdited, setBranchEdited] = useState<string | null>(null);
  const [base, setBase] = useState("");
  const [fetchFirst, setFetchFirst] = useState(true);
  const [copyFiles, setCopyFiles] = useState<readonly string[]>([]);
  const [setupScript, setSetupScript] = useState("");
  const [checked, setChecked] = useState<CheckedBranch | null>(null);
  // 시각 이름은 연 시각으로 고정 (입력 중 분이 바뀌어도 브랜치가 흔들리지 않게)
  const [openedAt] = useState(() => new Date());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  // 저장소 기본값 (열 때마다 새 폼이라 한 번)
  useEffect(() => {
    hasAdeBridge() &&
      void window.ade.invoke("workspaces.defaults", {}).then((result) => {
        const value = result.ok ? result.value : null;
        setDefaults(value);
        value && setBase(value.defaultBase);
        value && setFetchFirst(value.fetchBase);
        value && setCopyFiles(value.copyFiles.length > 0 ? value.copyFiles : value.copySuggestions);
        value && setSetupScript(value.setupScript ?? "");
      });
  }, []);

  // 한글 설명이면 멈춘 뒤 영어 이름 생성
  useEffect(() => {
    const text = nameSource;
    const timer = needsGeneratedName(text)
      ? setTimeout(() => void suggestName(text).then((name) => name && setGenerated(name)), NAME_DEBOUNCE_MS)
      : null;
    return () => {
      timer && clearTimeout(timer);
    };
  }, [nameSource, suggestName]);

  const prefix = defaults?.branchPrefix ?? "claude/";
  // 이미 있는 브랜치 이름은 시각 이름에서 피함 (같은 분에 여러 개 만들 때)
  const taken = takenNamesOf(prefix, [...(defaults?.branches ?? []), ...items.map((item) => item.branch)]);
  const branch = branchEdited ?? branchOf(prefix, nameFromPrompt(nameSource, generated, openedAt, taken));
  // 브랜치 확인 (E3): 입력이 멈춘 뒤
  useEffect(() => {
    // 브랜치가 바뀐 뒤 늦게 온 이전 결과는 버림 (지금 브랜치 결과를 덮어 확인 중에 멈추지 않게)
    const run = { current: true };
    const timer = hasAdeBridge()
      ? setTimeout(
          () =>
            void window.ade
              .invoke("workspaces.checkBranch", { branch })
              .then((result) => run.current && setChecked({ branch, check: result.ok ? result.value : null })),
          CHECK_DEBOUNCE_MS,
        )
      : null;
    return () => {
      run.current = false;
      timer && clearTimeout(timer);
    };
  }, [branch]);

  const problem = defaults ? sheetProblemOf(defaults.hasCommits, branch, checkFor(branch, checked)) : null;
  // 브랜치 확인이 끝나기 전엔 만들 수 없음 (다른 작업 공간이 쓰는 브랜치로 만들다 실패하지 않게)
  const checking = hasAdeBridge() && isChecking(branch, checked);
  const usedByName =
    problem?.kind === "inUse" ? (items.find((item) => item.id === problem.usedBy)?.name ?? null) : null;
  const ready = defaults !== null && canCreate(problem) && !checking && base !== "" && !busy;
  const create = async (): Promise<void> => {
    setBusy(true);
    // 분기면 먼저 대화를 복제 (실패하면 대화 없이 만들지 않고 멈춤)
    const forked = fork ? await forkSession(fork.upToMessageId) : null;
    const forkFailed = fork !== null && forked === null;
    forkFailed && setError("대화를 분기하지 못했습니다. 대화가 저장된 뒤 다시 시도하세요.");
    const result =
      hasAdeBridge() && !forkFailed
        ? await window.ade.invoke("workspaces.create", {
            prompt: prompt.trim() || null,
            name: nameOfBranch(branch),
            branch,
            base,
            fetch: fetchFirst,
            copyFiles: [...copyFiles],
            setupScript: setupScript.trim() || null,
            ...(forked ? { fork: { sessionId: forked, carryChanges, sourceId: scope.id } } : {}),
          })
        : null;
    setBusy(false);
    result?.ok ? closeNewWorkspaceSheet() : result && !result.ok && setError(result.error.message);
  };
  const toggleCopy = (pattern: string, on: boolean): void =>
    setCopyFiles((current) => (on ? [...new Set([...current, pattern])] : current.filter((item) => item !== pattern)));
  const copyOptions = [...new Set([...(defaults?.copySuggestions ?? []), ...copyFiles])];
  return (
    <Sheet
      open
      onOpenChange={(open) => open || closeNewWorkspaceSheet()}
      title={fork ? "새 작업 공간으로 분기" : "새 작업 공간"}
      initialFocus={promptRef}
      wide
      actions={
        <>
          <Button variant="secondary" onClick={closeNewWorkspaceSheet}>
            취소
          </Button>
          <Button variant="primary" disabled={!ready} loading={busy} onClick={() => void create()}>
            만들고 시작 ⏎
          </Button>
        </>
      }
    >
      <form
        data-component="NewWorkspaceSheet"
        data-fork={fork ? "" : undefined}
        className="flex flex-col gap-stack-md"
        onSubmit={(event) => {
          event.preventDefault();
          ready && void create();
        }}
      >
        {fork && (
          <div
            data-component="ForkPoint"
            className="flex flex-col gap-stack-xs rounded-lg bg-surface-sunken p-inset-card"
          >
            <span className="flex items-center gap-2 text-callout text-fg">
              <Icon concept="fork" size={12} />
              분기 지점: “{fork.point.split("\n")[0]}”까지의 대화
            </span>
            <span className="text-caption text-fg-secondary">
              지금 작업 공간의 HEAD에서 새 브랜치를 만들고, 이 지점까지의 대화를 이어서 엽니다.
            </span>
            <Checkbox checked={carryChanges} onCheckedChange={setCarryChanges}>
              커밋하지 않은 변경 가져오기
            </Checkbox>
          </div>
        )}
        <label className="flex flex-col gap-stack-xs">
          <span className="text-callout text-fg">
            {fork ? "새 작업 공간에서 이어서 할 일 (선택)" : "무엇을 맡길까요?"}
          </span>
          <textarea
            ref={promptRef}
            value={prompt}
            rows={3}
            placeholder="예: 로그인 토큰이 만료되면 재로그인 화면으로 보내도록 고쳐 줘"
            onChange={(event) => setPrompt(event.target.value)}
            // ⌘⏎ 만들고 시작 (⏎는 줄바꿈)
            onKeyDown={(event) => {
              const submit = event.key === "Enter" && event.metaKey && !event.nativeEvent.isComposing && ready;
              submit && event.preventDefault();
              submit && void create();
            }}
            className="resize-none rounded-md border border-separator-strong bg-surface-raised px-4 py-3 text-body text-fg placeholder:text-fg-tertiary focus-visible:outline-2 focus-visible:outline-accent"
          />
          <span className="text-caption text-fg-tertiary">비워 두면 작업 공간만 만들고 빈 대화로 엽니다.</span>
        </label>
        <Field
          label="브랜치"
          {...(problem && problem.kind !== "existing" ? { error: problemText(problem, usedByName) ?? "" } : {})}
          {...(problem?.kind === "existing" ? { description: problemText(problem, null) ?? "" } : {})}
        >
          <Input
            value={branch}
            onChange={(event) => setBranchEdited((event.target as HTMLInputElement).value)}
            spellCheck={false}
          />
        </Field>
        {problem?.kind === "inUse" && (
          <Button
            size="sm"
            variant="secondary"
            className="self-start"
            onClick={() => {
              closeNewWorkspaceSheet();
              enterWorkspace(problem.usedBy);
            }}
          >
            그 작업 공간으로 이동
          </Button>
        )}
        <div className="flex items-center gap-4">
          <span className="w-(--select-min-w) text-callout text-fg">기준</span>
          <Select
            label="기준 브랜치"
            size="md"
            value={base}
            onValueChange={setBase}
            options={(defaults?.branches ?? [base]).filter(Boolean).map((name) => ({ value: name, label: name }))}
          />
          <Checkbox checked={fetchFirst} onCheckedChange={setFetchFirst}>
            먼저 원격에서 최신으로 가져오기
          </Checkbox>
        </div>
        <p className="text-callout text-fg-secondary">
          <Icon concept="model" size={12} /> 모델·권한: 지금 설정 따름 ({modelSummary})
        </p>
        <Disclosure summary="고급: 복사할 파일 · 설정 스크립트">
          <div className="flex flex-col gap-stack-sm pt-stack-xs">
            <span className="text-caption text-fg-secondary">
              폴더 위치: ~/.claude-ade/worktrees/… (저장소 밖 — 다른 작업 공간의 감시·검색에 섞이지 않게)
            </span>
            <span className="text-callout text-fg">
              {items.find((item) => item.isPrimary)?.name ?? "저장소"}에서 복사할 파일
            </span>
            {copyOptions.length === 0 && <span className="text-caption text-fg-tertiary">제안할 파일이 없습니다.</span>}
            {copyOptions.map((pattern) => (
              <Checkbox
                key={pattern}
                checked={copyFiles.includes(pattern)}
                onCheckedChange={(on) => toggleCopy(pattern, on)}
              >
                <code className="text-caption">{pattern}</code>
              </Checkbox>
            ))}
            <Field
              label="설정 스크립트"
              description={`작업 공간 폴더에서 실행합니다. ADE_WORKSPACE_INDEX로 포트를 나눌 수 있습니다.${defaults?.setupSuggestion && !setupScript ? ` 제안: ${defaults.setupSuggestion}` : ""}`}
            >
              <Input
                value={setupScript}
                placeholder={defaults?.setupSuggestion ?? "예: npm ci"}
                onChange={(event) => setSetupScript((event.target as HTMLInputElement).value)}
                spellCheck={false}
              />
            </Field>
          </div>
        </Disclosure>
        {defaults && defaults.running > 0 && (
          <p data-component="UsageNote" className="text-caption text-fg-secondary">
            ⓘ 지금 {defaults.running}개가 응답 중입니다. 동시에 돌릴수록 구독 한도가 더 빨리 찹니다.
          </p>
        )}
        {error && (
          <p role="alert" className="text-callout text-danger">
            {error}
          </p>
        )}
      </form>
    </Sheet>
  );
};

/**
 * 새 작업 공간 시트 (설계 6.1, 목업 17-10): 설명 하나 → [만들고 시작] → 바로 들어감
 * 열 때마다 새 폼 (입력 중이던 프롬프트로 채움, 6.2)
 */
export const NewWorkspaceSheet: React.FC<NewWorkspaceSheetProps> = (props) => {
  const sheet = useWorkspacesStore((state) => state.sheet);
  return sheet.open ? <NewWorkspaceForm {...props} initialPrompt={sheet.prompt} fork={sheet.fork} /> : null;
};

import { useRef, useState } from "react";
import { openNewWorkspaceSheet } from "../workspaces/use-workspaces.mts";
import { useComposerDraft } from "../../stores/composer-draft.mts";
import { Button } from "../../components/ui/Button.tsx";
import type { BranchActions as GitBranchActions } from "../git/use-branch-actions.mts";
import { Icon } from "../../theme/icons.tsx";
import { branchDraftOf, slugSelection } from "./branch-draft.mts";

type ProtectedBranchNoticeProps = {
  readonly branch: string;
  // 새 브랜치 이름 제안 (feat/ + 대화 제목 슬러그)
  readonly suggestion: string;
  // 브랜치 만들기·전환·목록 (타이틀 바 브랜치 메뉴와 같은 명령). 없으면 [이대로 진행]만
  readonly ops?: GitBranchActions;
  // 브랜치를 옮긴 뒤: 승인은 사용자가 따로 결정 (포커스를 [이번만 허용]으로)
  readonly onReady: () => void;
  // [이대로 진행]: 보호 브랜치에서 그대로 수정하기로 함 (그때부터 승인 버튼이 열림)
  readonly onProceed: () => void;
  // 승인보다 먼저 받을 기본 버튼 ([새 브랜치 만들기…], 없으면 [이대로 진행]) — 카드가 포커스를 줌
  readonly primaryRef?: React.Ref<HTMLButtonElement>;
};

// 옮긴 결과 (성공 한 줄로 접힘)
type Done = { readonly name: string; readonly created: boolean };

/**
 * 보호 브랜치 경고 (M4-07, DS 11.28, GT-14, 목업 14-14·14-15): 첫 Edit/Write 승인 카드 위
 * [새 브랜치 만들기…] → 슬러그가 선택된 제안 이름 + 실행될 명령 → [만들고 전환] / 이미 있으면 [기존 브랜치로 전환]
 * 브랜치를 옮겨도 이 승인을 대신 허용하지 않음 — 수정 내용을 보고 고르는 결정은 따로
 * 결정은 두 단계: 어디서 작업할지 먼저 (⏎ 한 번에 경고를 지나쳐 보호 브랜치가 바로 수정되던 문제, UX-AUDIT C1)
 */
export const ProtectedBranchNotice: React.FC<ProtectedBranchNoticeProps> = ({
  branch,
  suggestion,
  ops,
  onReady,
  onProceed,
  primaryRef,
}) => {
  const composerDraftApi = useComposerDraft.useApi();
  const [mode, setMode] = useState<"notice" | "editing" | "dismissed">("notice");
  const [name, setName] = useState(suggestion);
  const [existing, setExisting] = useState<readonly string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  // 처음 포커스될 때만 슬러그 선택 (다시 포커스할 때 고치던 글을 덮지 않게)
  const selected = useRef(false);
  const draft = branchDraftOf(name, existing);
  const startEditing = (): void => {
    setMode("editing");
    // 입력 중 "이미 있음"을 바로 알리려고 로컬 브랜치 목록을 한 번 읽음
    void ops?.load().then((branches) => branches && setExisting(branches.local.map((item) => item.name)));
  };
  const cancel = (): void => {
    setMode("notice");
    setError(null);
  };
  const run = async (target: string, created: boolean): Promise<void> => {
    setBusy(true);
    const failed = (await (created ? ops?.create(target) : ops?.switchTo(target, false))) ?? null;
    setBusy(false);
    setError(failed);
    failed === null && setDone({ name: target, created });
    failed === null && onReady();
  };
  const proceed = (): void => {
    setMode("dismissed");
    onProceed();
  };
  return mode === "dismissed" ? (
    // 그대로 진행해도 경고는 한 줄로 남김: 허용 버튼이 어느 브랜치를 고치는지 함께 읽히게
    <p
      role="status"
      data-component="ProtectedBranchNotice"
      data-state="proceed"
      className="mx-inset-card flex items-center gap-2 rounded-lg bg-warning-subtle px-4 py-3 text-callout text-fg"
    >
      <Icon concept="protectedBranch" size={12} className="shrink-0 text-warning" />
      <span className="min-w-0 flex-1 truncate">
        보호 브랜치 <code className="font-mono">{branch}</code>에서 그대로 진행합니다
      </span>
    </p>
  ) : done ? (
    <p
      role="status"
      data-component="ProtectedBranchNotice"
      data-state="done"
      className="mx-inset-card flex items-center gap-2 rounded-lg bg-success-subtle px-4 py-3 text-callout text-fg"
    >
      <Icon concept="resultSuccess" size={12} className="shrink-0 text-success" />
      <span className="min-w-0 flex-1 truncate">
        <code className="font-mono">{done.name}</code>
        {done.created ? " 브랜치를 만들고 전환했습니다" : " 브랜치로 전환했습니다"}
      </span>
    </p>
  ) : (
    <div
      role="note"
      data-component="ProtectedBranchNotice"
      className="mx-inset-card flex flex-col gap-2 rounded-lg bg-warning-subtle px-4 py-3 text-callout text-fg"
    >
      <p className="flex items-center gap-2">
        <Icon concept="protectedBranch" size={12} className="text-warning" />
        <span className="flex-1">
          <code className="font-mono">{branch}</code> 브랜치에서 작업하려고 합니다.
        </span>
        {mode === "notice" && ops && (
          <Button size="sm" variant="secondary" ref={primaryRef} data-default-action onClick={startEditing}>
            <Icon concept="branchNew" size={12} />새 브랜치 만들기…
          </Button>
        )}
        {/* 보호 브랜치를 지키면서 병렬로 (설계 E10): 새 작업 공간 시트를 대화 첫 프롬프트로 채워 엶 */}
        {mode === "notice" && (
          <Button size="sm" variant="secondary" onClick={() => openNewWorkspaceSheet(composerDraftApi.getState().text)}>
            <Icon concept="workspaceNew" size={12} />새 작업 공간에서 시작
          </Button>
        )}
        {mode === "notice" && (
          <Button
            size="sm"
            variant="plain"
            {...(ops ? {} : { ref: primaryRef, "data-default-action": true })}
            onClick={proceed}
          >
            이대로 진행
          </Button>
        )}
      </p>
      {mode === "notice" && (
        <p className="text-caption text-fg-secondary">수정을 허용하기 전에 어디서 작업할지 먼저 고르세요.</p>
      )}
      {mode === "editing" && (
        <div className="flex flex-col gap-1">
          <p className="text-caption text-fg-secondary">
            새 브랜치에서 작업합니다. 커밋하지 않은 변경은 새 브랜치로 함께 옮겨집니다.
          </p>
          <div className="flex items-center gap-2">
            <input
              aria-label="새 브랜치 이름"
              aria-invalid={draft.kind === "exists" || undefined}
              autoFocus
              value={name}
              onFocus={(event) => {
                const [start, end] = slugSelection(event.currentTarget.value);
                !selected.current && event.currentTarget.setSelectionRange(start, end);
                selected.current = true;
              }}
              onChange={(event) => {
                setName(event.target.value);
                setError(null);
              }}
              onKeyDown={(event) => {
                const submit = event.key === "Enter" && !event.nativeEvent.isComposing && draft.kind === "ok";
                const escape = event.key === "Escape";
                (submit || escape) && event.preventDefault();
                (submit || escape) && event.stopPropagation();
                submit && void run(draft.name, true);
                escape && cancel();
              }}
              className="h-control-sm min-w-0 flex-1 rounded-md bg-surface-raised px-2 font-mono text-callout text-fg outline-2 outline-accent aria-invalid:outline-danger"
            />
            <Button
              size="sm"
              variant="primary"
              loading={busy && draft.kind === "ok"}
              disabled={draft.kind !== "ok"}
              onClick={() => draft.kind === "ok" && void run(draft.name, true)}
            >
              만들고 전환
            </Button>
            <Button size="sm" variant="plain" onClick={cancel}>
              취소
            </Button>
          </div>
          {draft.kind === "exists" ? (
            <div role="alert" className="flex items-center gap-2 text-caption text-fg">
              <span className="min-w-0 flex-1">
                <code className="font-mono">{draft.name}</code> 브랜치가 이미 있습니다. 다른 이름을 쓰거나 그 브랜치로
                전환하세요.
              </span>
              <Button size="sm" variant="secondary" loading={busy} onClick={() => void run(draft.name, false)}>
                기존 브랜치로 전환
              </Button>
            </div>
          ) : (
            // 실행될 명령을 숨기지 않음 (Git 친화): 어디서 갈라지는지와 그대로의 git 명령
            <p data-component="BranchCommandHint" className="truncate text-caption text-fg-tertiary">
              {branch}에서 분기 ·{" "}
              <code className="font-mono">git switch -c {draft.kind === "ok" ? draft.name : "…"}</code>
            </p>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-caption text-danger">
          {error}
        </p>
      )}
    </div>
  );
};

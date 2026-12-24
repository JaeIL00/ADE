import { openSettings } from "../settings/open-settings.mts";
import { BranchCompare } from "./BranchCompare.tsx";
import { Segmented } from "../../components/ui/Segmented.tsx";
import { ScopeHead } from "../workspaces/ScopeHead.tsx";
import { DelayedLoading } from "../../components/ui/DelayedLoading.tsx";
import { InlineError } from "../../components/ui/InlineError.tsx";
import { EmptyState } from "../../components/ui/EmptyState.tsx";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { gitHookAttachment } from "#shared/domain/attachment.mts";
import { projectPathOf } from "#shared/domain/html-preview.mts";
import { terminalLinksOf } from "#shared/domain/terminal-links.mts";
import { requestComposerFocus } from "../../stores/composer-focus.mts";
import { useOpenBridge } from "../../stores/open-bridge.mts";
import { useLayoutStore } from "../../stores/layout.mts";
import { useTerminalStore } from "../../stores/terminal.mts";
import { useScope } from "../../stores/scope.mts";
import { addAttachmentToChat } from "../../stores/selection-bridge.mts";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { AlertDialog } from "../../components/ui/AlertDialog.tsx";
import { Badge } from "../../components/ui/Badge.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Disclosure } from "../../components/ui/Disclosure.tsx";
import { RecentCommits } from "./RecentCommits.tsx";
import { PublishSheet } from "./PublishSheet.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import {
  type WorkspaceClient,
  useGitLineStat,
  useGitLog,
  useGitStatus,
  usePrLastGood,
  usePrLookup,
} from "../../queries/fs.mts";
import {
  type PrBaseline,
  baselineKeyOf,
  prRefreshHint,
  pushedSince,
  readBaseline,
  writeBaseline,
} from "./pr-baseline.mts";
import type { Plan, PlanChecks } from "#shared/domain/plan.mts";
import { mergeCheckOf, recordLocalCheck } from "#shared/domain/review-record.mts";
import { LocalCheckLine } from "./LocalCheckLine.tsx";
import { reviewRecordKeyOf, useReviewRecord } from "../../stores/review-records.mts";
import { Icon, type IconConcept } from "../../theme/icons.tsx";
import { CommitComposer, type GenerateResult } from "./CommitComposer.tsx";
import { GitDirRow, GitFileRow, type RowAction } from "./GitFileRow.tsx";
import { PullRequestArea } from "./PullRequestArea.tsx";
import { type PrSheetResult, PullRequestSheet } from "./PullRequestSheet.tsx";
import { hasChecks, prFollowUpOf, prToolOf, prUnavailableReason, unknownHostOf } from "./pr-model.mts";
import { useChatStore } from "../../stores/chat.mts";
import { type PrRequestContext, parsePrRequest } from "#shared/domain/pr-request.mts";
import type { PullRequestInfo } from "#shared/domain/pr.mts";
import type { GitFileRow as Row, GitTreeRow, SyncAction } from "./git-model.mts";
import {
  GITIGNORE_DEFAULT,
  SECTION_ROW_LIMIT,
  gitTreeRows,
  limitRows,
  splitGitFiles,
  suggestsGitignore,
  syncActionOf,
} from "./git-model.mts";
import { useViewPrefs } from "../../stores/view-prefs.mts";
import { type GitNotice, useGitActions } from "./use-git-actions.mts";
import { useGiteaConfig } from "./use-gitea-config.mts";
import { clearGitCommand, useGitCommand } from "../../stores/git-command.mts";
import { UnknownHostPrompt } from "./UnknownHostPrompt.tsx";
import { errorToast, useToast } from "../../components/ui/Toast.tsx";
import { failureMessage } from "../../lib/error-text.mts";

type GitPanelProps = {
  readonly client: WorkspaceClient;
  // 작업 공간 폴더 (PR 리뷰 기록 키, CR-04)
  readonly root: string;
  // 행 클릭 → diff 탭 (staged: HEAD ↔ 인덱스, 아니면 인덱스 ↔ 작업 트리)
  readonly onOpenDiff: (path: ProjectPath, staged: boolean) => void;
  // 최근 커밋의 변경 파일 → 그 커밋의 diff
  readonly onOpenCommitDiff: (path: ProjectPath, hash: string, shortHash: string) => void;
  // 충돌 파일은 diff가 아니라 파일 자체를 엶 (충돌 표시 확인·직접 수정)
  readonly onOpenFile: (path: ProjectPath) => void;
  // 충돌 해결을 새 대화로 요청. 대화를 쓸 수 없으면 없음
  readonly onResolveConflicts?: ((paths: readonly ProjectPath[]) => Promise<void>) | undefined;
  // push: 커밋만 했고 원격이 있으면 토스트에 [푸시] 바로가기 (목업 08-07)
  readonly onCommitted: (shortHash: string, pushed: boolean, push?: () => void) => void;
  // 푸시 성공: 푸시한 곳("origin/feat/x", 모르면 null) · 지금 PR을 만들 수 있는지 (목업 08-09 토스트의 [PR 만들기])
  readonly onPushed: (pushed: { readonly target: string | null; readonly canCreatePr: boolean }) => void;
  // pull 성공 (updated: 새 커밋을 받았는지)
  readonly onPulled: (updated: boolean) => void;
  // 커밋 메시지 AI 생성 (M4-05)
  readonly onGenerateMessage?: () => Promise<GenerateResult>;
  // PR 만들기·수정 요청을 메인 대화로 (M4-10)
  readonly onRequestPr?: (ctx: PrRequestContext) => Promise<boolean>;
  // 열린 PR 코드 리뷰를 새 대화로 (⌥⌘R과 같은 길). 대화를 쓸 수 없으면 없음
  readonly onRequestReview?: ((pr: PullRequestInfo) => void) | undefined;
  // 병합 전 로컬 검증: Host가 검사 명령을 직접 돌림 (채팅 없음)
  readonly onRequestLocalCheck?: ((pr: PullRequestInfo) => void) | undefined;
  // 로컬 검증 결과: 계획이 있으면 계획의 것(pr null, 모든 PR에), 없으면 이 창에서 마지막으로 돌린 그 PR 것
  readonly localChecks?: {
    readonly running: boolean;
    readonly checks: PlanChecks | null;
    readonly pr: number | null;
  };
  // 브랜치 비교 파일 → 공통 조상 ↔ HEAD diff (설계 6.4.1)
  readonly onOpenRangeDiff?: (path: ProjectPath, from: string, to: string, label: string) => void;
  // 열린 작업 계획 (목업 24-10): PR 요청은 그 PR·병합 단계로, 패널에는 캡션 한 줄만
  readonly plan?: Plan | null;
  // PR 시트 [검사 먼저]: 계획 검사 실행
  readonly onRunPlanChecks?: () => Promise<PlanChecks | null>;
  // 병합·닫힌 PR 뒤 [새 PR 만들기]에서 계획이 없을 때 [새 계획]
  readonly onCreatePlan?: () => void;
  // 병합 전 점검 카드 [병합…]: 계획표 PR·병합 행과 같은 병합 시트 (목업 24-12)
  readonly onMerge?: (() => void) | undefined;
};

// Git 저장소가 아닐 때 (GT-12)
const GitEmptyState: React.FC<{ readonly onInit: () => void }> = ({ onInit }) => (
  <EmptyState
    component="GitEmptyState"
    icon="git"
    fill={false}
    title="Git 저장소가 아닙니다"
    description="저장소를 만들면 변경 추적과 커밋을 쓸 수 있습니다."
    actions={<Button onClick={onInit}>저장소 초기화</Button>}
  />
);

const NOTICE_COMPONENT: Readonly<Record<GitNotice["kind"], string>> = {
  commit: "CommitErrorNotice",
  push: "PushErrorNotice",
  pull: "PullErrorNotice",
  stage: "GitErrorNotice",
  unstage: "GitErrorNotice",
  discard: "GitErrorNotice",
};

// 확인 문구에 나열할 경로 수 (넘으면 "외 N개")
const DISCARD_PREVIEW = 3;

const discardSummary = (paths: readonly ProjectPath[]): string =>
  paths.length > DISCARD_PREVIEW
    ? `${paths.slice(0, DISCARD_PREVIEW).join(", ")} 외 ${paths.length - DISCARD_PREVIEW}개`
    : paths.join(", ");

// 섹션 머리글 오른쪽 일괄 동작 (행 동작과 같은 모양)
const SectionActions: React.FC<{ readonly actions: readonly RowAction[] }> = ({ actions }) => (
  <span className="flex items-center gap-1 pr-inset-panel">
    {actions.map((action) => (
      <IconButton key={action.label} {...action} />
    ))}
  </span>
);

// 확인 대화상자 대상: staged면 인덱스까지 HEAD로
type DiscardTarget = { readonly paths: readonly ProjectPath[]; readonly staged: boolean };

const SYNC_ICON: Readonly<Record<SyncAction["kind"], IconConcept>> = { pull: "pull", push: "push", publish: "push" };

const syncLabel = (action: SyncAction): string =>
  action.kind === "pull" ? `풀 ↓${action.count}` : action.kind === "push" ? `푸시 ↑${action.count}` : "브랜치 게시";

type SectionListProps = {
  readonly label: string;
  // 접힘 key 접두
  readonly section: string;
  readonly rows: readonly Row[];
  readonly tree: boolean;
  readonly collapsed: ReadonlySet<string>;
  readonly onToggle: (key: string) => void;
  readonly renderFile: (row: Row, depth: number) => React.ReactNode;
  // 폴더 행 일괄 동작 (트리 보기)
  readonly dirActions: (paths: readonly ProjectPath[]) => readonly RowAction[];
};

// 섹션 파일 목록: 목록 보기는 평면, 트리 보기는 폴더 행 + 들여쓴 파일 행 (백로그 1)
const SectionList: React.FC<SectionListProps> = ({
  label,
  section,
  rows,
  tree,
  collapsed,
  onToggle,
  renderFile,
  dirActions,
}) => {
  // 변경이 아주 많으면 앞부분만 그리고 "더 보기" (5,000행이면 DOM 노드 약 7만 개, PF0)
  const [limit, setLimit] = useState(SECTION_ROW_LIMIT);
  const items: readonly GitTreeRow[] = tree
    ? gitTreeRows(rows, collapsed, section)
    : rows.map((row) => ({ kind: "file" as const, key: `${section}:${row.path}`, row, depth: 0 }));
  const { shown, hidden } = limitRows(items, limit);
  return (
    <>
      {/* 파일 아이콘은 평소 흑백, 목록 위에 포인터가 있을 때 컬러 (탐색기와 같은 규칙) */}
      <ul aria-label={label}>
        {shown.map((item) =>
          item.kind === "dir" ? (
            <GitDirRow
              key={item.key}
              name={item.name}
              depth={item.depth}
              count={item.paths.length}
              expanded={item.expanded}
              onToggle={() => onToggle(item.key)}
              actions={dirActions(item.paths)}
            />
          ) : (
            renderFile(item.row, item.depth)
          ),
        )}
      </ul>
      {hidden > 0 && (
        <div className="px-inset-panel py-stack-xs">
          <Button
            size="sm"
            variant="plain"
            className="w-full"
            onClick={() => setLimit((current) => current + SECTION_ROW_LIMIT)}
          >
            {hidden.toLocaleString()}개 더 보기
          </Button>
        </div>
      )}
    </>
  );
};

// hook 출력 한 줄: 프로젝트 파일 경로:줄은 눌러서 편집기 그 줄로 (목업 08-08 — 터미널 출력 링크와 같은 기준)
const LinkedLine: React.FC<{ readonly line: string }> = ({ line }) => {
  const openBridgeApi = useOpenBridge.useApi();
  const { root, openAt } = openBridgeApi.getState();
  const links = terminalLinksOf(line).flatMap((link) => {
    const path = link.kind === "file" && root ? projectPathOf(link.path, root) : null;
    return link.kind === "file" && path ? [{ ...link, project: path }] : [];
  });
  return links.length === 0 ? (
    <>{line}</>
  ) : (
    <>
      {links.map((link, index) => (
        <Fragment key={link.start}>
          {line.slice(links[index - 1]?.end ?? 0, link.start)}
          <button
            type="button"
            title="편집기에서 열기"
            onClick={() => openAt?.(link.project, link.line, link.column)}
            className="text-link hover:underline"
          >
            {line.slice(link.start, link.end)}
          </button>
        </Fragment>
      ))}
      {line.slice(links.at(-1)?.end ?? 0)}
    </>
  );
};

// 커밋·푸시·stage 실패 안내 — 커밋 hook 실패는 출력을 펼친 채 + "Claude에게 보내기" (목업 08-08: 실패 → Claude가 고침 → 다시 커밋)
type NoticeAction = { readonly label: string; readonly run: () => void; readonly busy: boolean };

const NoticeBanner: React.FC<{
  readonly notice: GitNotice;
  readonly onDismiss: () => void;
  // 안내가 권하는 다음 동작 하나 (DS 13.1 "오류는 다음 행동 하나와 함께") — 푸시 거부의 "Pull 후 다시 시도"
  readonly action?: NoticeAction | undefined;
}> = ({ notice, onDismiss, action }) => {
  const [summary, ...details] = notice.error.message.split("\n");
  const hookFailed = notice.error.code === "GIT_HOOK_FAILED";
  const output = details.join("\n");
  return (
    <div
      data-component={NOTICE_COMPONENT[notice.kind]}
      role="alert"
      className="mx-inset-panel mb-stack-sm flex flex-col gap-stack-xs rounded-lg bg-danger-subtle p-inset-card text-callout text-fg"
    >
      <div className="flex items-start gap-2">
        <Icon concept="blocked" className="text-danger" />
        <span className="flex-1">{summary}</span>
        <button
          type="button"
          aria-label="안내 닫기"
          onClick={onDismiss}
          className="rounded-xs text-fg-secondary hover:text-fg"
        >
          <Icon concept="close" size={12} />
        </button>
      </div>
      {details.length > 0 && (
        <Disclosure
          defaultOpen={hookFailed}
          summary={<span className="text-caption text-fg-secondary">출력 보기</span>}
        >
          <pre
            data-component="GitNoticeOutput"
            className="max-h-(--notice-output-max) overflow-auto font-mono text-code whitespace-pre-wrap text-fg-secondary"
          >
            {details.map((line, index) => (
              <Fragment key={index}>
                {index > 0 && "\n"}
                <LinkedLine line={line} />
              </Fragment>
            ))}
          </pre>
        </Disclosure>
      )}
      {action && (
        <div className="flex">
          <Button size="sm" variant="secondary" loading={action.busy} onClick={action.run}>
            <Icon concept="terminalCommand" size={12} />
            {action.label}
          </Button>
        </div>
      )}
      {hookFailed && output.trim() && (
        <div className="flex">
          {/* 첨부만 하고 보내지 않음 — 무엇을 고칠지 덧붙여 보내게 */}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              addAttachmentToChat(gitHookAttachment(output, crypto.randomUUID()));
              requestComposerFocus();
            }}
          >
            <Icon concept="sessions" size={12} />
            Claude에게 보내기
          </Button>
        </div>
      )}
    </div>
  );
};

/**
 * Git 패널 (DS 11.13, 목업 GitPanel): 브랜치·ahead/behind → 안내 → 커밋 입력 → Staged·Changes
 */
// 섹션 머리글: 행과 같은 규칙으로 배경은 4px부터, chevron은 정렬선 A(12px)에 (DS 5.6)
const SECTION_TRIGGER = "ml-2 pl-4";

// 이 패널에서 마지막으로 한 커밋·푸시 (hash: 따로 푸시만 했으면 null, target: 올라간 원격 브랜치)
type CommitResult = { readonly hash: string | null; readonly pushed: boolean; readonly target: string | null };

// 결과 한 줄 문구 (커밋만 했으면 아직 원격에 없다는 것까지)
const commitResultText = ({ hash, pushed, target }: CommitResult): string =>
  [
    hash ? (pushed ? "커밋하고 푸시함" : "커밋함") : "푸시함",
    hash,
    pushed ? `${target ?? "원격"}에 올림` : "아직 푸시하지 않음",
  ]
    .filter((part): part is string => part !== null)
    .join(" · ");

// 마지막 커밋·푸시 결과 (변경이 없을 때만, 새 변경이 생기면 사라짐)
const CommitResultLine: React.FC<{ readonly result: CommitResult }> = ({ result }) => (
  <p
    role="status"
    data-component="CommitResult"
    data-pushed={result.pushed}
    className="flex items-center gap-2 px-inset-panel py-stack-xs text-callout text-fg"
  >
    <Icon concept="resultSuccess" size={12} className="shrink-0 text-success" />
    <span className="min-w-0 truncate">{commitResultText(result)}</span>
  </p>
);

export const GitPanel: React.FC<GitPanelProps> = ({
  client,
  root,
  onOpenDiff,
  onOpenCommitDiff,
  onOpenFile,
  onResolveConflicts,
  onCommitted,
  onPushed,
  onPulled,
  onGenerateMessage,
  onRequestPr,
  onRequestReview,
  onRequestLocalCheck,
  localChecks,
  onOpenRangeDiff,
  plan = null,
  onRunPlanChecks,
  onCreatePlan,
  onMerge,
}) => {
  // 변경 사항 · 브랜치 비교 (설계 6.4.1)
  const [view, setView] = useState<"changes" | "compare">("changes");
  const scope = useScope();
  const gitCommandApi = useGitCommand.useApi();
  const terminalApi = useTerminalStore.useApi();
  const layoutApi = useLayoutStore.useApi();
  const status = useGitStatus(client);
  const lineStat = useGitLineStat(client);
  const chatRunning = useChatStore((state) => state.running);
  // 원격이 없으면 푸시 바로가기를 넘기지 않음 (누르면 반드시 실패)
  const hasRemote = status.data != null && status.data.noRemote !== true;
  // 푸시 알림에 실을 것 — PR 조회가 아래에서 끝나므로 최신 값을 ref로 (효과에서 갱신)
  const pushContext = useRef<{ readonly target: string | null; readonly canCreatePr: boolean }>({
    target: null,
    canCreatePr: false,
  });
  // 마지막 커밋·푸시 결과: 토스트는 몇 초 뒤 사라져 패널에 "변경 사항 없음"만 남았음 (UX-AUDIT G2)
  const [lastResult, setLastResult] = useState<CommitResult | null>(null);
  const handleCommitted = useCallback(
    (hash: string, pushed: boolean, push?: () => void) => {
      setLastResult({ hash, pushed, target: pushed ? pushContext.current.target : null });
      onCommitted(hash, pushed, hasRemote && !pushed ? push : undefined);
    },
    [onCommitted, hasRemote],
  );
  const handlePushed = useCallback(() => {
    // 커밋만 한 뒤 따로 푸시하면 그 커밋이 올라간 것
    setLastResult((current) => ({ hash: current?.hash ?? null, pushed: true, target: pushContext.current.target }));
    onPushed(pushContext.current);
  }, [onPushed]);
  const git = useGitActions(client, handleCommitted, handlePushed, onPulled);
  const [discardTarget, setDiscardTarget] = useState<DiscardTarget | null>(null);
  const discardChanges = (targets: readonly ProjectPath[]): void => setDiscardTarget({ paths: targets, staged: false });
  const discardStaged = (targets: readonly ProjectPath[]): void => setDiscardTarget({ paths: targets, staged: true });
  // 트리 보기 (백로그 1): 선호는 설정에 저장, 접힘은 패널 상태
  const tree = useViewPrefs((state) => state.gitTree);
  const setViewPrefs = useViewPrefs((state) => state.set);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const toggleCollapsed = (key: string): void =>
    setCollapsed((current) => {
      const next = new Set(current);
      current.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  const listProps = { tree, collapsed, onToggle: toggleCollapsed };
  const lists = useMemo(() => splitGitFiles(status.data?.files ?? []), [status.data]);
  // 루트 .gitignore가 있는지 (목업 08-13 제안): 추적하지 않는 파일 수가 바뀔 때만 다시 확인, 모르면 null
  const untrackedCount = (status.data?.files ?? []).filter((file) => file.worktree === "untracked").length;
  const [hasGitignore, setHasGitignore] = useState<boolean | null>(null);
  const [gitignoreDismissed, setGitignoreDismissed] = useState(false);
  useEffect(() => {
    const active = { value: true };
    untrackedCount > 0 &&
      void client.request("fs.readFile", { path: ".gitignore" as ProjectPath }).then((result) => {
        active.value && setHasGitignore(result.ok || result.error.code !== "FILE_NOT_FOUND");
      });
    return () => {
      active.value = false;
    };
  }, [client, untrackedCount]);
  // 새 파일로만 만듦 (이미 있으면 덮지 않음 — expectedMtimeMs null)
  const createGitignore = async (): Promise<void> => {
    const result = await client.request("fs.writeFile", {
      path: ".gitignore" as ProjectPath,
      text: GITIGNORE_DEFAULT,
      expectedMtimeMs: null,
    });
    result.ok
      ? setHasGitignore(true)
      : toast.add(errorToast(failureMessage(".gitignore를 만들지 못했습니다.", result.error)));
  };
  const paths = (rows: readonly Row[]): readonly ProjectPath[] => rows.map((row) => row.path);
  const clean = lists.conflicts.length === 0 && lists.staged.length === 0 && lists.changes.length === 0;
  // 새 변경이 생기면 지난 결과는 지금 상태가 아님 (렌더 중 이전 값과 비교: effect 안 setState 대신)
  const [wasClean, setWasClean] = useState(clean);
  clean !== wasClean && setWasClean(clean);
  clean !== wasClean && !clean && lastResult !== null && setLastResult(null);
  const [resolving, setResolving] = useState(false);
  const resolveConflicts = async (): Promise<void> => {
    setResolving(true);
    await onResolveConflicts?.(paths(lists.conflicts));
    setResolving(false);
  };
  const branch = status.data?.branch;
  const pr = usePrLookup(client, branch?.head ?? null);
  // 모르는 호스트 (목업 16-10): 한 번 묻고, 등록하면 PR을 다시 조회
  const { gitea, save: saveGitea } = useGiteaConfig();
  const unknownHost = unknownHostOf(pr.data, gitea.ignored);
  const toast = useToast();
  const registerGitea = async (hostname: string): Promise<void> => {
    const saved = await saveGitea({ ...gitea, domains: [...gitea.domains, hostname] });
    saved &&
      toast.add({
        title: "Gitea로 등록함",
        type: "success",
        description: hostname,
        // 글로 위치를 말하는 대신 바로 그 설정으로
        actionProps: { children: "설정 열기", onClick: () => openSettings("git") },
      });
    saved && void pr.refetch();
  };
  const prLastGood = usePrLastGood(branch?.head ?? null);
  const omitted = status.data?.omitted ?? 0;
  const noRemote = status.data?.noRemote === true;
  const sync = syncActionOf(branch, noRemote);
  // 팔레트에서 고른 Git 동작 (푸시·풀·모두 stage): 상태를 읽은 뒤 버튼과 같은 길로 한 번 실행
  const syncing = git.busy === "pull" || git.busy === "push";
  const [prSheet, setPrSheet] = useState<"create" | "edit" | null>(null);
  // 병합·닫힌 PR 뒤 새 PR인데 계획이 없으면 먼저 "새 계획을 만들까요?" (답하면 이번 시트에서는 다시 묻지 않음)
  const [planAsked, setPlanAsked] = useState(false);
  const openSheet = (mode: "create" | "edit"): void => {
    setPlanAsked(false);
    setPrSheet(mode);
  };
  const [prPending, setPrPending] = useState<"create" | "edit" | null>(null);
  const prTool = prToolOf(pr.data);
  // 커밋 · 푸시 · PR 한 번에 (목업 16-12): PR 만들기·수정을 요청할 수 있을 때만 (PR 영역 버튼과 같은 조건)
  const prFollowUpMode = prTool && onRequestPr && branch && !branch.detached ? prFollowUpOf(pr.data) : null;
  useEffect(() => {
    pushContext.current = { target: branch?.upstream ?? null, canCreatePr: prFollowUpMode === "create" };
  }, [branch?.upstream, prFollowUpMode]);
  // 팔레트에서 고른 Git 동작 (푸시·풀·모두 stage·PR): 상태를 읽은 뒤 버튼과 같은 길로 한 번 실행 — PR은 조회가 끝난 뒤
  const pendingGit = useGitCommand((state) => state.pending);
  useEffect(() => {
    // 저장소의 최신 값으로 (개발 모드에서 효과가 두 번 돌아도 한 번만 실행)
    const latest = gitCommandApi.getState().pending;
    const command = status.data !== undefined && (latest !== "pr" || !pr.isPending) ? latest : null;
    command && clearGitCommand(scope);
    command === "push" && void git.push(sync?.kind === "publish");
    command === "pull" && void git.pull();
    command === "stageAll" && lists.changes.length > 0 && void git.stage(lists.changes.map((row) => row.path));
    // PR: 없으면 만들기·열려 있으면 수정 시트, 둘 다 안 되면 아무 일 없이 끝내지 않고 이유를
    // 시트 열기는 다음 틱에 (효과 본문에서 바로 상태를 바꾸면 렌더가 연달아 일어남)
    const sheet = command === "pr" ? prFollowUpMode : null;
    sheet &&
      queueMicrotask(() => {
        setPlanAsked(false);
        setPrSheet(sheet);
      });
    command === "pr" &&
      !prFollowUpMode &&
      toast.add({
        title: "PR을 만들거나 수정할 수 없습니다",
        description: prUnavailableReason(pr.data, branch?.detached === true),
      });
  }, [
    pendingGit,
    status.data,
    pr.isPending,
    pr.data,
    git,
    sync?.kind,
    lists.changes,
    prFollowUpMode,
    toast,
    branch?.detached,
    gitCommandApi,
    scope,
  ]);
  // staged가 없으면 Changes를 모두 stage한 뒤 커밋 (VS Code smart commit). stage가 실패하면 커밋하지 않음
  const stageIfNone = async (): Promise<boolean> => lists.staged.length > 0 || (await git.stage(paths(lists.changes)));
  const commit = async (message: string, andPush: boolean): Promise<boolean> =>
    (await stageIfNone()) && (await git.commit(message, andPush));
  const prFollowUp = prFollowUpMode
    ? {
        label: prFollowUpMode === "edit" ? "커밋 · 푸시 · PR 수정" : "커밋 · 푸시 · PR 만들기",
        commitPush: async (message: string) =>
          (await stageIfNone()) ? git.commitSteps(message, true) : { committed: false, pushed: false },
        open: () => openSheet(prFollowUpMode),
      }
    : null;
  const prHost = pr.data && "host" in pr.data ? pr.data.host : null;
  const foundPr = pr.data?.status === "found" ? pr.data.pr : null;
  // 대화가 요청을 처리하는 동안만 대기 표시 (만들기는 PR이 조회되면 끝)
  const chatBusy = useChatStore((state) => state.running || state.queued.length > 0);
  const pending = prPending !== null && chatBusy && !(prPending === "create" && foundPr);
  // 다른 턴이 도는 동안 보낸 PR 요청은 아직 대화 대기열에 (목업 16-11) — "작업 중"이 아니라 "대기 중"
  const prQueued = useChatStore(
    (state) => state.running && state.queued.some((message) => parsePrRequest(message.text) !== null),
  );
  const unpushed = branch?.upstream ? branch.ahead : null;
  // PR 본문을 마지막으로 맞춘 커밋 (목업 16-09): 앱이 요청을 보낸 순간의 HEAD, 이후 푸시한 커밋이 있으면 힌트
  const log = useGitLog(client, true);
  const baselineKey = prHost && branch && !branch.detached ? baselineKeyOf(prHost, branch.head) : null;
  const [savedBaselines, setSavedBaselines] = useState<Readonly<Record<string, PrBaseline>>>({});
  const baseline = baselineKey ? (savedBaselines[baselineKey] ?? readBaseline(baselineKey)) : null;
  const refreshHint =
    foundPr && (foundPr.state === "open" || foundPr.state === "draft") && baseline
      ? prRefreshHint(pushedSince(log, baseline, unpushed ?? 0))
      : null;
  // 병합 전 점검 (CR-06): 리뷰 기록 + 마지막 리뷰 이후 푸시된 커밋
  const openPr = foundPr && (foundPr.state === "open" || foundPr.state === "draft") ? foundPr : null;
  const askPlan =
    prSheet === "create" && foundPr !== null && !openPr && !plan && onCreatePlan !== undefined && !planAsked;
  const savedRecord = useReviewRecord(openPr ? reviewRecordKeyOf(root, openPr.number) : null);
  const shownChecks =
    localChecks && (localChecks.pr === null || localChecks.pr === openPr?.number) ? localChecks.checks : null;
  // 계획에 남긴 검사도 병합 전 점검에 (계획이 있으면 PR 기록 대신 계획에 남으므로)
  const reviewRecord = shownChecks ? recordLocalCheck(savedRecord, shownChecks) : savedRecord;
  const mergeCheck = openPr
    ? mergeCheckOf(
        reviewRecord,
        reviewRecord && reviewRecord.rounds > 0
          ? pushedSince(log, { sha: reviewRecord.reviewedSha }, unpushed ?? 0)
          : null,
        // CI 체크가 있으면 PR 카드에 이미 보이므로 로컬 검증 행은 CI 없는 PR만
        hasChecks(openPr)
          ? null
          : {
              commitsSinceCheck: reviewRecord?.localCheck
                ? pushedSince(log, { sha: reviewRecord.localCheck.sha }, unpushed ?? 0)
                : null,
            },
      )
    : null;
  // 푸시 거부는 늘 양쪽에 새 커밋(갈라짐) — 빨리 감기 pull로는 못 합침(목업 08-11의 갈라짐 안내).
  // 터미널에 합치기 명령을 입력해 두고 실행은 사용자가 ⏎로 (충돌을 사용자가 보며 처리)
  const mergeInTerminal = (): void => {
    terminalApi.getState().queueInput("git pull --rebase");
    layoutApi.getState().dispatch({ type: "bottomTab", tab: "terminal", reveal: true });
  };
  const requestPr = async (result: PrSheetResult): Promise<void> => {
    const mode = prSheet;
    // 푸시 안 된 커밋이 있으면 먼저 푸시 (PR-05)
    const pushed = unpushed === 0 ? true : await git.pushOnly(unpushed === null);
    // 요청은 새 대화 탭으로 가므로 시트를 먼저 닫음
    pushed && setPrSheet(null);
    const sent =
      pushed && mode && prTool && prHost && onRequestPr
        ? await onRequestPr({
            ...result,
            host: prHost,
            tool: prTool,
            mode:
              mode === "edit" && foundPr
                ? { kind: "edit", number: foundPr.number, url: foundPr.url }
                : { kind: "create" },
          })
        : false;
    sent && setPrPending(mode);
    // 이 요청으로 Claude가 본문을 지금 커밋까지 맞춤 (푸시 뒤라 HEAD = 원격)
    const head = log[0]?.hash;
    sent && baselineKey && head && writeBaseline(baselineKey, { sha: head });
    sent && baselineKey && head && setSavedBaselines((saved) => ({ ...saved, [baselineKey]: { sha: head } }));
  };

  return (
    <div data-component="GitPanel" className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-bar-md shrink-0 items-center gap-2 px-inset-panel">
        <span className="shrink-0 section-label">소스 제어</span>
        <IconButton
          icon={tree ? "listView" : "treeView"}
          label={tree ? "목록으로 보기" : "트리로 보기"}
          onClick={() => setViewPrefs({ gitTree: !tree })}
        />
        {/* 지금 브랜치 표시만 (전환은 탐색기 범위 머리의 브랜치 캡슐에서만) */}
        {branch && (
          <Badge data-component="GitBranchLabel" className="ml-auto min-w-0 shrink">
            <Icon concept="git" size={12} className="shrink-0" />
            <span className="truncate">{branch.head}</span>
            {branch.upstream && (
              <span className="shrink-0 text-fg-tertiary numeric">
                ↑{branch.ahead} ↓{branch.behind}
              </span>
            )}
          </Badge>
        )}
        {/* behind는 마지막 fetch 기준이라 0이어도 받아 볼 수 있게 항상 둠 */}
        {branch?.upstream && (
          <IconButton
            icon="pull"
            label="풀 (fetch 후 fast-forward)"
            ariaLabel="풀"
            disabled={git.busy !== null}
            loading={git.busy === "pull"}
            onClick={() => void git.pull()}
          />
        )}
      </header>
      {/* 범위 머리 (설계 4.8): 이 패널은 지금 작업 공간만 */}
      <ScopeHead />
      {/* 변경 사항 | 브랜치 비교 (설계 6.4.1): 다른 브랜치와의 비교는 이 명시적 동작으로만 */}
      {status.data && onOpenRangeDiff && (
        <div className="flex shrink-0 px-inset-panel pb-stack-xs">
          <Segmented
            label="보기"
            value={view}
            onValueChange={setView}
            options={[
              { value: "changes", label: "변경 사항" },
              { value: "compare", label: "브랜치 비교" },
            ]}
          />
        </div>
      )}

      {view === "compare" && status.data && onOpenRangeDiff ? (
        <BranchCompare client={client} onOpenDiff={onOpenRangeDiff} />
      ) : status.data === null ? (
        <GitEmptyState onInit={() => void git.init()} />
      ) : status.data === undefined ? (
        // 상태를 아직 모를 때 빈 목록을 그리면 변경 없음으로 읽힘
        <div className="px-inset-panel py-stack-sm text-callout text-fg-secondary">
          {/* 오류는 다음 행동 하나와 함께 (DS 13.1) */}
          {status.isError ? (
            <InlineError
              component="GitStatusError"
              message="Git 상태를 불러오지 못했습니다."
              detail={(status.error as { readonly message?: string } | null)?.message}
              onRetry={() => void status.refetch()}
              retrying={status.isFetching}
            />
          ) : (
            <p role="status">
              <DelayedLoading>Git 상태를 불러오는 중…</DelayedLoading>
            </p>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {unknownHost && (
            <UnknownHostPrompt
              hostname={unknownHost}
              onRegister={() => void registerGitea(unknownHost)}
              onIgnore={() => void saveGitea({ ...gitea, ignored: [...gitea.ignored, unknownHost] })}
            />
          )}
          <PullRequestArea
            lastGood={prLastGood}
            refreshHint={refreshHint}
            lookup={pr.data}
            onRetry={() => void pr.refetch()}
            pending={pending}
            queued={pending && prQueued}
            onCreate={prTool && onRequestPr && branch && !branch.detached ? () => openSheet("create") : undefined}
            onEdit={prTool && onRequestPr ? () => openSheet("edit") : undefined}
            onReview={onRequestReview}
            mergeCheck={mergeCheck}
            onLocalCheck={onRequestLocalCheck}
            localCheckRunning={localChecks?.running ?? false}
            onMerge={onMerge}
            localCheckLine={
              openPr && onRequestLocalCheck && (shownChecks || localChecks?.running) ? (
                <LocalCheckLine
                  client={client}
                  checks={shownChecks}
                  running={localChecks?.running ?? false}
                  onRun={() => onRequestLocalCheck(openPr)}
                />
              ) : null
            }
          />
          {/* 계획 정보는 두지 않고 어디로 가는지만 (목업 24-10) */}
          {plan && (
            <p
              data-component="GitPlanCaption"
              className="truncate px-inset-panel pb-stack-xs text-caption text-fg-tertiary"
            >
              계획 '{plan.goal.split("\n")[0]}'의 PR·병합 단계로 열림
            </p>
          )}
          {prSheet && !askPlan && (
            <PullRequestSheet
              client={client}
              mode={prSheet}
              unpushed={unpushed}
              queueing={chatRunning}
              pushError={git.notice?.kind === "push" ? git.notice.error : null}
              onMergeInTerminal={() => {
                setPrSheet(null);
                mergeInTerminal();
              }}
              onClose={() => setPrSheet(null)}
              onSubmit={requestPr}
              plan={plan}
              {...(onRunPlanChecks ? { onRunPlanChecks } : {})}
            />
          )}
          {git.notice && (
            <NoticeBanner
              notice={git.notice}
              onDismiss={git.dismissNotice}
              action={
                git.notice.error.code === "GIT_PUSH_REJECTED"
                  ? { label: "터미널에서 합치기", run: mergeInTerminal, busy: false }
                  : undefined
              }
            />
          )}
          <CommitComposer
            canCommit={lists.staged.length > 0 || lists.changes.length > 0}
            busy={git.busy === "commit"}
            onCommit={commit}
            {...(onGenerateMessage ? { onGenerate: onGenerateMessage } : {})}
            canPush={!noRemote}
            clean={clean}
            {...(prFollowUp ? { prFollowUp } : {})}
          />
          {/* 동기화 버튼은 한 자리에 하나만: 풀 → 푸시 → 게시 (게시는 upstream 설정 확인 시트를 거침) */}
          {sync && (
            <div className="px-inset-panel pb-stack-sm">
              <Button
                size="sm"
                data-component="GitSyncButton"
                className="w-full"
                disabled={git.busy !== null && !syncing}
                loading={syncing}
                // "브랜치 게시"는 그 자체가 원격 연결: 바로 게시 (실패한 뒤 같은 뜻을 다른 말로 다시 묻지 않음, VS Code Publish Branch)
                onClick={() => void (sync.kind === "pull" ? git.pull() : git.push(sync.kind === "publish"))}
              >
                {!syncing && <Icon concept={SYNC_ICON[sync.kind]} size={12} />}
                <span className="numeric">{syncLabel(sync)}</span>
              </Button>
            </div>
          )}
          {/* 변경 없음 (목업 08-14): 원격과도 맞으면 확인된 끝 상태라 빈 상태(작업 탭·문제 패널과 같은 문법),
              올릴 커밋이 남았으면 다음 할 일(동기화 버튼)이 주인공이라 한 줄 */}
          {clean && lastResult && <CommitResultLine result={lastResult} />}
          {clean &&
            (sync === null ? (
              <EmptyState
                component="GitClean"
                role="status"
                fill={false}
                icon="resultSuccess"
                tone="success"
                title="변경 사항 없음"
                description="작업 트리가 마지막 커밋과 같습니다."
              />
            ) : (
              <p role="status" className="px-inset-panel py-stack-sm text-callout text-fg-secondary">
                커밋할 변경 사항이 없습니다.
              </p>
            ))}
          {/* 충돌 파일은 해결 전까지 맨 위 별도 섹션에 (stage = 해결됨으로 표시) */}
          {lists.conflicts.length > 0 && (
            <Disclosure
              defaultOpen
              triggerClassName={SECTION_TRIGGER}
              summary={<span className="section-label">Merge Changes ({lists.conflicts.length})</span>}
              actions={
                <SectionActions
                  actions={[
                    {
                      icon: "stage",
                      label: "모두 해결됨으로 stage",
                      onClick: () => void git.stage(paths(lists.conflicts)),
                    },
                  ]}
                />
              }
            >
              {onResolveConflicts && (
                <div className="flex flex-col gap-stack-xs px-inset-panel pb-stack-xs">
                  <Button
                    size="sm"
                    variant="secondary"
                    className="w-full"
                    loading={resolving}
                    onClick={() => void resolveConflicts()}
                  >
                    {!resolving && <Icon concept="aiGenerate" size={12} />}
                    AI로 충돌 해결
                  </Button>
                  <span className="text-caption text-fg-secondary">
                    새 대화 탭에서 Claude에게 충돌 해결을 맡깁니다.
                  </span>
                </div>
              )}
              <SectionList
                label="Merge Changes"
                section="m"
                rows={lists.conflicts}
                {...listProps}
                renderFile={(row, depth) => (
                  <GitFileRow
                    key={`m-${row.path}`}
                    row={row}
                    depth={depth}
                    tree={tree}
                    onOpen={() => onOpenFile(row.path)}
                    actions={[{ icon: "stage", label: "해결됨으로 stage", onClick: () => void git.stage([row.path]) }]}
                  />
                )}
                dirActions={(dirPaths) => [
                  { icon: "stage", label: "해결됨으로 stage", onClick: () => void git.stage(dirPaths) },
                ]}
              />
            </Disclosure>
          )}
          {/* 빈 섹션은 숨김 (머리글만 남으면 소음) */}
          {lists.staged.length > 0 && (
            <Disclosure
              defaultOpen
              triggerClassName={SECTION_TRIGGER}
              summary={<span className="section-label">Staged ({lists.staged.length})</span>}
              actions={
                <SectionActions
                  actions={[
                    { icon: "discard", label: "모두 변경 취소", onClick: () => discardStaged(paths(lists.staged)) },
                    { icon: "unstage", label: "모두 unstage", onClick: () => void git.unstage(paths(lists.staged)) },
                  ]}
                />
              }
            >
              <SectionList
                label="Staged"
                section="s"
                rows={lists.staged}
                {...listProps}
                renderFile={(row, depth) => (
                  <GitFileRow
                    key={`s-${row.path}`}
                    row={row}
                    stat={lineStat.staged.get(row.path)}
                    depth={depth}
                    tree={tree}
                    onOpen={() => onOpenDiff(row.path, true)}
                    actions={[
                      { icon: "discard", label: "변경 취소", onClick: () => discardStaged([row.path]) },
                      { icon: "unstage", label: "unstage", onClick: () => void git.unstage([row.path]) },
                    ]}
                  />
                )}
                dirActions={(dirPaths) => [
                  { icon: "discard", label: "폴더 변경 취소", onClick: () => discardStaged(dirPaths) },
                  { icon: "unstage", label: "폴더 unstage", onClick: () => void git.unstage(dirPaths) },
                ]}
              />
            </Disclosure>
          )}
          {/* .gitignore 제안 (목업 08-13): 의존성·빌드 폴더가 통째로 Changes에 올라와 실수로 커밋되지 않게 — 선택, 닫을 수 있음 */}
          {!gitignoreDismissed && suggestsGitignore(status.data?.files ?? [], hasGitignore) && (
            <div
              data-component="GitignoreSuggestion"
              role="note"
              className="mx-inset-panel mb-stack-sm flex flex-col gap-stack-xs rounded-lg bg-info-subtle p-inset-card text-callout"
            >
              <p className="flex items-start gap-2 text-fg">
                <Icon concept="info" size={12} className="mt-1 shrink-0 text-info" />
                node_modules 같은 의존성·빌드 폴더를 제외하는 .gitignore를 만들까요?
              </p>
              <div className="flex items-center gap-2 pl-5">
                <Button size="sm" onClick={() => void createGitignore()}>
                  만들기
                </Button>
                <Button size="sm" variant="plain" onClick={() => setGitignoreDismissed(true)}>
                  닫기
                </Button>
              </div>
            </div>
          )}
          {lists.changes.length > 0 && (
            <Disclosure
              defaultOpen
              triggerClassName={SECTION_TRIGGER}
              summary={<span className="section-label">Changes ({lists.changes.length})</span>}
              actions={
                <SectionActions
                  actions={[
                    { icon: "discard", label: "모두 변경 취소", onClick: () => discardChanges(paths(lists.changes)) },
                    { icon: "stage", label: "모두 stage", onClick: () => void git.stage(paths(lists.changes)) },
                  ]}
                />
              }
            >
              <SectionList
                label="Changes"
                section="c"
                rows={lists.changes}
                {...listProps}
                renderFile={(row, depth) => (
                  <GitFileRow
                    key={`c-${row.path}`}
                    row={row}
                    stat={lineStat.changes.get(row.path)}
                    depth={depth}
                    tree={tree}
                    onOpen={() => onOpenDiff(row.path, false)}
                    actions={[
                      { icon: "discard", label: "변경 취소", onClick: () => discardChanges([row.path]) },
                      { icon: "stage", label: "stage", onClick: () => void git.stage([row.path]) },
                    ]}
                  />
                )}
                dirActions={(dirPaths) => [
                  { icon: "discard", label: "폴더 변경 취소", onClick: () => discardChanges(dirPaths) },
                  { icon: "stage", label: "폴더 stage", onClick: () => void git.stage(dirPaths) },
                ]}
              />
            </Disclosure>
          )}
          {/* 최근 커밋 (GT-10): 변경 섹션 아래, 접힌 채 시작 */}
          {status.data && (
            <RecentCommits
              client={client}
              branch={status.data.branch}
              triggerClassName={SECTION_TRIGGER}
              onOpenCommitDiff={onOpenCommitDiff}
            />
          )}
          {/* 상한을 넘은 저장소: 빠진 수와 다음 행동 */}
          {omitted > 0 && (
            <p role="status" className="px-inset-panel py-2 text-caption text-fg-secondary">
              변경이 너무 많아 {omitted.toLocaleString()}개는 목록에 표시하지 않았습니다. 빌드 결과나 의존성 폴더라면
              .gitignore에 추가하세요.
            </p>
          )}
        </div>
      )}

      {/* R3: 되돌릴 수 없음, 기본 포커스 취소 */}
      <AlertDialog
        open={discardTarget !== null}
        onOpenChange={(open) => open || setDiscardTarget(null)}
        title={`변경 사항 ${discardTarget?.paths.length ?? 0}개를 되돌릴까요?`}
        description={`${discardSummary(discardTarget?.paths ?? [])}의 ${discardTarget?.staged ? "stage한 변경과 작업 트리 변경을 모두 버리고 마지막 커밋으로 되돌립니다. 새로 추가한 파일" : "변경을 버립니다. 새 파일"}은 삭제됩니다. 이 작업은 되돌릴 수 없습니다.`}
        confirmLabel="되돌리기"
        destructive
        onConfirm={() => discardTarget && void git.discard(discardTarget.paths, discardTarget.staged)}
      />

      {/* 닫으면(계획 없이 PR) 시트로 이어 감 */}
      <AlertDialog
        open={askPlan}
        onOpenChange={(open) => open || setPlanAsked(true)}
        title="새 계획을 만들까요?"
        description="이전 PR은 병합됐거나 닫혔어요. 새 계획을 만들면 새 PR이 그 계획의 PR·병합 단계에 붙어요."
        confirmLabel="새 계획"
        cancelLabel="계획 없이 PR"
        defaultFocus="confirm"
        onConfirm={() => {
          setPrSheet(null);
          onCreatePlan?.();
        }}
      />

      <PublishSheet
        client={client}
        open={git.needUpstream}
        busy={git.busy === "push"}
        onCancel={git.cancelUpstream}
        onPublish={() => void git.push(true)}
      />
    </div>
  );
};

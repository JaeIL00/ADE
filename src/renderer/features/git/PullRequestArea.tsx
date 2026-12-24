import { useEffect, useRef } from "react";
import type { PrLookup, PullRequestInfo } from "#shared/domain/pr.mts";
import type { MergeCheck } from "#shared/domain/review-record.mts";
import { MergeCheckCard } from "./MergeCheckCard.tsx";
import { cn } from "../../lib/cn.mts";
import { useLayoutStore } from "../../stores/layout.mts";
import { useTerminalStore } from "../../stores/terminal.mts";
import { type WorkspaceScope, useScope } from "../../stores/scope.mts";
import { Badge } from "../../components/ui/Badge.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Tooltip } from "../../components/ui/Tooltip.tsx";
import { Icon, type IconConcept } from "../../theme/icons.tsx";
import {
  HOST_LABEL,
  PR_STATE_LABEL,
  REVIEW_LABEL,
  type PrLastGood,
  checksLabel,
  checksPageOf,
  checksStatus,
  failedChecksText,
  type PrNotice,
  prNotice,
  prView,
  terminalCommandEnded,
} from "./pr-model.mts";

type PullRequestAreaProps = {
  readonly lookup: PrLookup | undefined;
  // PR 만들기·수정 (M4-10). 도구를 쓸 수 없으면(인증·CLI 없음) 없음
  readonly onCreate?: (() => void) | undefined;
  readonly onEdit?: (() => void) | undefined;
  // 열린 PR 코드 리뷰 요청 (새 대화, ⌥⌘R과 같은 길). 대화를 시작할 수 없으면 없음
  readonly onReview?: ((pr: PullRequestInfo) => void) | undefined;
  // 요청을 보낸 뒤 결과를 기다리는 중
  readonly pending?: boolean;
  // 그중 아직 대화 대기열에 있음 (다른 턴이 끝나야 보내짐, 목업 16-11)
  readonly queued?: boolean;
  // 조회 다시 시도 (실패해 이전 값을 보이는 중일 때)
  readonly onRetry?: () => void;
  // 이 브랜치에서 마지막으로 확인한 PR (목업 16-08)
  readonly lastGood?: PrLastGood | null;
  // 본문을 맞춘 뒤 푸시한 커밋이 있으면 "새 커밋 2개 · 본문 갱신 필요" (목업 16-09)
  readonly refreshHint?: string | null;
  // 열린·초안 PR의 병합 전 점검 (CR-06)
  readonly mergeCheck?: MergeCheck | null;
  // 병합 전 로컬 검증 (Host가 직접 실행)
  readonly onLocalCheck?: ((pr: PullRequestInfo) => void) | undefined;
  readonly localCheckRunning?: boolean;
  // 로컬 검증 결과 한 줄 (열린·초안 PR 카드 아래, 결과가 없으면 null)
  readonly localCheckLine?: React.ReactNode;
  // 병합 시트 열기 (병합 전 점검 카드 [병합…])
  readonly onMerge?: (() => void) | undefined;
};

const clockOf = (at: number): string =>
  new Date(at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });

// 상태 캡슐 색 (DS 11.26: 열림 success, 초안 보조, 병합 accent, 닫힘 3차)
const STATE_TONE: Readonly<Record<PullRequestInfo["state"], "success" | "neutral" | "accent">> = {
  open: "success",
  draft: "neutral",
  merged: "accent",
  closed: "neutral",
};

const STATE_ICON: Readonly<Record<PullRequestInfo["state"], IconConcept>> = {
  open: "pullRequest",
  draft: "pullRequestDraft",
  merged: "merged",
  closed: "pullRequest",
};

// 체크 상태 표시 (목업 16-05): 진행 중은 회전 — 아직 결과가 아님을 모양으로도
const CHECKS_ICON: Readonly<Record<ReturnType<typeof checksStatus>, IconConcept>> = {
  failed: "resultFailed",
  pending: "spinner",
  passed: "resultSuccess",
};
const CHECKS_TONE: Readonly<Record<ReturnType<typeof checksStatus>, string>> = {
  failed: "text-danger",
  pending: "animate-spin text-fg-secondary",
  passed: "text-success",
};

// `코드` 표기 → <code>
const Rich: React.FC<{ readonly text: string }> = ({ text }) => (
  <>
    {text.split("`").map((part, index) =>
      index % 2 === 1 ? (
        <code key={index} className="font-mono text-code">
          {part}
        </code>
      ) : (
        part
      ),
    )}
  </>
);

type PullRequestCardProps = {
  readonly pr: PullRequestInfo;
  readonly onEdit?: (() => void) | undefined;
  // 병합·닫힘 PR에서 새 PR 만들기
  readonly onCreate?: (() => void) | undefined;
  readonly onReview?: ((pr: PullRequestInfo) => void) | undefined;
  // 새로 고치지 못해 이전 값을 보이는 중 (목업 16-08)
  readonly stale?: { readonly message: string; readonly at: number } | null;
  readonly onRetry?: (() => void) | undefined;
  readonly refreshHint?: string | null;
};

export const PullRequestCard: React.FC<PullRequestCardProps> = ({
  pr,
  onEdit,
  onCreate,
  onReview,
  stale = null,
  onRetry,
  refreshHint = null,
}) => (
  <div
    data-component="PullRequestCard"
    className="flex flex-col gap-stack-xs rounded-lg border border-separator p-inset-card text-callout"
  >
    <div className="flex items-start gap-2">
      <Icon concept={STATE_ICON[pr.state]} className="text-fg-secondary" />
      <span className="min-w-0 flex-1">
        <span className="text-fg-secondary numeric">#{pr.number}</span> <span className="text-fg">{pr.title}</span>
      </span>
      <Badge tone={STATE_TONE[pr.state]} className={pr.state === "closed" ? "text-fg-tertiary" : undefined}>
        {PR_STATE_LABEL[pr.state]}
      </Badge>
    </div>
    {/* 리뷰어가 보는 본문이 지금 커밋과 어긋남: [PR 수정]으로 바로 맞추게 */}
    {refreshHint && (
      <p
        data-component="PullRequestRefreshHint"
        className="flex items-center gap-2 rounded-md bg-accent-subtle px-4 py-1 text-caption text-accent"
      >
        <Icon concept="commit" size={12} className="shrink-0" />
        {refreshHint}
      </p>
    )}
    {/* 상태 줄 → 실패한 체크 이름 → 동작 줄 (실패 이름이 동작 아래로 떨어져 체크와 끊겨 보이지 않게) */}
    {(pr.checks || (pr.review && pr.state === "open")) && (
      <div className="flex flex-wrap items-center gap-2 text-caption text-fg-secondary">
        {pr.checks && (
          <span
            data-component="PullRequestChecks"
            data-status={checksStatus(pr.checks)}
            className="flex items-center gap-1"
          >
            <Icon
              concept={CHECKS_ICON[checksStatus(pr.checks)]}
              size={12}
              className={CHECKS_TONE[checksStatus(pr.checks)]}
            />
            {checksLabel(pr.checks)}
          </span>
        )}
        {/* 리뷰 요약은 열린 PR만 (초안은 리뷰 전, 병합·닫힘은 끝난 일), 변경 요청은 할 일이 있어 경고로 (목업 16-06) */}
        {pr.review &&
          pr.state === "open" &&
          (pr.review === "changesRequested" ? (
            <span data-component="PullRequestReview" className="flex items-center gap-1 text-warning">
              <Icon concept="warning" size={12} />
              {REVIEW_LABEL[pr.review]}
            </span>
          ) : (
            <span data-component="PullRequestReview">{REVIEW_LABEL[pr.review]}</span>
          ))}
      </div>
    )}
    {/* 어느 체크가 실패했는지 (목업 16-06): GitHub면 누르면 체크 페이지 */}
    {failedChecksText(pr.checks) && (
      <p data-component="PullRequestFailedChecks" className="truncate text-caption text-danger">
        {checksPageOf(pr.url) ? (
          <a href={checksPageOf(pr.url) ?? undefined} target="_blank" rel="noreferrer" className="hover:underline">
            {failedChecksText(pr.checks)}
          </a>
        ) : (
          failedChecksText(pr.checks)
        )}
      </p>
    )}
    <div className="flex items-center gap-2 text-caption">
      {onEdit && (pr.state === "open" || pr.state === "draft") && (
        <button type="button" onClick={onEdit} className="text-accent hover:underline">
          PR 수정
        </button>
      )}
      {/* 리뷰 스킬로 새 대화에서 리뷰 → 그 대화의 [리뷰 확인]·[중요 n개 수정]으로 이어감 */}
      {onReview && (pr.state === "open" || pr.state === "draft") && (
        <Tooltip label="새 대화에서 리뷰 스킬로 이 PR을 리뷰합니다" shortcut="git.reviewPr">
          <button type="button" onClick={() => onReview(pr)} className="text-accent hover:underline">
            코드 리뷰
          </button>
        </Tooltip>
      )}
      {/* 병합·닫힌 PR의 브랜치에서 이어서 작업했으면 새 PR로 (예전엔 카드만 남고 만들 길이 없었음) */}
      {onCreate && (pr.state === "merged" || pr.state === "closed") && (
        <button type="button" onClick={onCreate} className="text-accent hover:underline">
          새 PR 만들기
        </button>
      )}
      {/* https 링크는 Main의 창 열기 처리기가 기본 브라우저로 엶 */}
      <a href={pr.url} target="_blank" rel="noreferrer" className="ml-auto text-accent hover:underline">
        브라우저에서 열기
      </a>
    </div>
    {/* 값은 그대로 두고 언제 값인지 + 다시 시도 (실패 원문은 툴팁) */}
    {stale && (
      <p
        data-component="PullRequestStale"
        role="status"
        title={stale.message}
        className="flex items-center gap-2 text-caption text-fg-secondary"
      >
        <Icon concept="warning" size={12} className="shrink-0 text-warning" />
        <span className="min-w-0 flex-1">새로 고치지 못함 · 마지막 확인 {clockOf(stale.at)}</span>
        {onRetry && (
          <button type="button" onClick={onRetry} className="shrink-0 text-accent hover:underline">
            다시 시도
          </button>
        )}
      </p>
    )}
  </div>
);

// 터미널에서 할 일을 마치고 돌아오면 다시 조회 (목업 16-09): 창 포커스 · 터미널 명령 종료
const useRecheck = (active: boolean, recheck: (() => void) | undefined): void => {
  const terminalApi = useTerminalStore.useApi();
  const latest = useRef(recheck);
  useEffect(() => {
    latest.current = recheck;
  });
  useEffect(() => {
    const run = (): void => latest.current?.();
    const offTerminal = active
      ? terminalApi.subscribe((state, previous) => {
          terminalCommandEnded(state.tabs, previous.tabs) && run();
        })
      : undefined;
    active && window.addEventListener("focus", run);
    return () => {
      offTerminal?.();
      window.removeEventListener("focus", run);
    };
  }, [active, terminalApi]);
};

// 하단 터미널을 열고 명령을 입력해 둠 (실행은 사용자가 ⏎ — 브라우저 로그인 흐름을 직접 진행, PR-06 토큰을 받지 않음)
const openTerminalWith = (command: string, scope: WorkspaceScope): void => {
  useTerminalStore.of(scope).getState().queueInput(command);
  useLayoutStore.of(scope).getState().dispatch({ type: "bottomTab", tab: "terminal", reveal: true });
};

// 인증·CLI 안내 (목업 16-09): 원인 한 문장 + [터미널 열기] [다시 확인] + 돌아오면 다시 확인한다는 약속
const PullRequestNotice: React.FC<{ readonly notice: PrNotice; readonly onRetry?: (() => void) | undefined }> = ({
  notice,
  onRetry,
}) => {
  const scope = useScope();
  return (
    <div
      data-component="PullRequestNotice"
      role="status"
      className={cn(
        "flex flex-col gap-2 rounded-lg p-inset-card text-callout text-fg",
        notice.tone === "info" ? "bg-info-subtle" : "bg-warning-subtle",
      )}
    >
      <p className="flex gap-2">
        <Icon
          concept={notice.tone}
          size={16}
          className={cn("shrink-0", notice.tone === "info" ? "text-info" : "text-warning")}
        />
        <span>
          <Rich text={notice.text} />
        </span>
      </p>
      {(notice.command || onRetry) && (
        <div className="flex flex-wrap items-center gap-2 pl-6">
          {notice.command && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => notice.command && openTerminalWith(notice.command, scope)}
            >
              <Icon concept="terminalCommand" size={12} />
              터미널 열기
            </Button>
          )}
          {onRetry && (
            <Button size="sm" variant="plain" onClick={onRetry}>
              다시 확인
            </Button>
          )}
        </div>
      )}
      {notice.command && <p className="pl-6 text-caption text-fg-secondary">마치고 돌아오면 다시 확인합니다.</p>}
    </div>
  );
};

/**
 * Git 패널 상단 PR 영역 (PR-02·06, 읽기 전용): PR 카드 · 호스트 표시 · 인증/CLI 안내
 */
export const PullRequestArea: React.FC<PullRequestAreaProps> = ({
  lookup: latest,
  onCreate,
  onEdit,
  onReview,
  pending = false,
  queued = false,
  onRetry,
  lastGood = null,
  refreshHint = null,
  mergeCheck = null,
  onLocalCheck,
  localCheckRunning = false,
  localCheckLine = null,
  onMerge,
}) => {
  const view = latest ? prView(latest, lastGood) : null;
  const lookup = view?.shown;
  const notice = lookup ? prNotice(lookup) : null;
  const host = lookup && "host" in lookup ? lookup.host.kind : null;
  useRecheck(notice?.command != null, onRetry);
  return lookup && host ? (
    <section data-component="PullRequestArea" aria-label="PR" className="px-inset-panel pb-stack-sm">
      {pending ? (
        <p
          data-component="PullRequestPending"
          role="status"
          className="flex items-center gap-2 text-caption text-fg-secondary"
        >
          {/* 대기 중에 도는 표시를 두면 이미 시작한 것처럼 보임 — 시계로 기다림을 */}
          <Icon concept={queued ? "duration" : "spinner"} size={12} className={queued ? "" : "animate-spin"} />
          {queued
            ? "PR 요청 대기 중 · 지금 턴이 끝나면 Claude에게 보냅니다."
            : "Claude가 PR 작업 중… 대화에서 진행을 볼 수 있습니다."}
        </p>
      ) : lookup.status === "found" ? (
        <>
          <PullRequestCard
            pr={lookup.pr}
            onEdit={onEdit}
            onCreate={onCreate}
            onReview={onReview}
            stale={view?.stale ?? null}
            onRetry={onRetry}
            refreshHint={refreshHint}
          />
          {(lookup.pr.state === "open" || lookup.pr.state === "draft") && localCheckLine}
          {mergeCheck && (lookup.pr.state === "open" || lookup.pr.state === "draft") && (
            <MergeCheckCard
              check={mergeCheck}
              onReview={onReview ? () => onReview(lookup.pr) : undefined}
              onLocalCheck={onLocalCheck ? () => onLocalCheck(lookup.pr) : undefined}
              localCheckRunning={localCheckRunning}
              onMerge={onMerge}
            />
          )}
        </>
      ) : notice ? (
        <PullRequestNotice notice={notice} onRetry={onRetry} />
      ) : (
        // 좁은 패널에서 한 줄에 들어가게: 만들 수 있으면 버튼이 곧 "PR 없음" 표시, 없으면 글자로
        <div data-component="PullRequestNone" className="flex items-center gap-2 text-caption text-fg-secondary">
          {onCreate ? (
            <Button size="sm" variant="secondary" className="min-w-0 flex-1" onClick={onCreate}>
              <Icon concept="pullRequestCreate" size={12} />
              PR 만들기
            </Button>
          ) : (
            <span className="flex min-w-0 flex-1 items-center gap-2">
              <Icon concept="pullRequest" size={12} />
              열린 PR 없음
            </span>
          )}
          <Badge>{HOST_LABEL[host]}</Badge>
        </div>
      )}
    </section>
  ) : null;
};

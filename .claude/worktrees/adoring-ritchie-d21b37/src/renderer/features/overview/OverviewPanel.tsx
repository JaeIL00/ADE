import { DelayedLoading } from "../../components/ui/DelayedLoading.tsx";
import { COST_LABEL, useBillingStore } from "../../stores/billing.mts";
import { PathText } from "../../components/ui/PathText.tsx";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { JOBS_EMPTY, type Job, jobMetaOf, visibleJobs } from "#shared/domain/jobs.mts";
import {
  type ContextBreakdown,
  contextCategoryLabel,
  contextLevelOf,
  contextShares,
  formatCost,
  formatTokens,
} from "#shared/domain/usage.mts";
import { Badge } from "../../components/ui/Badge.tsx";
import { Disclosure } from "../../components/ui/Disclosure.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { Meter } from "../../components/ui/Meter.tsx";
import { FileIcon } from "../explorer/FileIcon.tsx";
import { cn } from "../../lib/cn.mts";
import { useChatStore } from "../../stores/chat.mts";
import { Icon, type IconConcept } from "../../theme/icons.tsx";
import { useSessionTotals } from "../usage/ContextCost.tsx";
import { TodoStatusMark, todoTextClass } from "../chat/TodoList.tsx";
import { type Output, attentionOf, outputsOf, sortOutputs, todoProgress } from "./overview-model.mts";

type OverviewPanelProps = {
  readonly root: string;
  readonly loadContext: () => Promise<ContextBreakdown | null>;
  readonly onOpenFile: (path: ProjectPath) => void;
  readonly onOpenInBrowser: (target: string) => void;
  readonly onStopJob: (taskId: string) => void;
  readonly onShowJobs: () => void;
};

// 카드 하나 (Claude 데스크톱 오른쪽 열처럼): 접을 수 있는 머리글 + 오른쪽 요약
const Section: React.FC<{
  readonly title: string;
  readonly aside?: React.ReactNode;
  readonly actions?: React.ReactNode;
  readonly children: React.ReactNode;
}> = ({ title, aside, actions, children }) => (
  <section
    data-component="OverviewSection"
    aria-label={title}
    className="rounded-lg border border-separator bg-surface-raised px-5 py-2 elevation-sm"
  >
    <Disclosure
      defaultOpen
      summary={
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="font-semibold text-fg">{title}</span>
          <span className="min-w-0 flex-1 truncate text-right text-caption text-fg-secondary numeric">{aside}</span>
        </span>
      }
      {...(actions ? { actions } : {})}
    >
      <div className="flex flex-col gap-stack-xs px-1 pt-1 pb-2">{children}</div>
    </Disclosure>
  </section>
);

const Empty: React.FC<{ readonly children: React.ReactNode }> = ({ children }) => (
  <p className="text-callout text-fg-tertiary">{children}</p>
);

// 진행 상황: 지금 상태(응답 중·답 대기) + 작업 목록
const ProgressSection: React.FC = () => {
  const todos = useChatStore((state) => state.todos);
  const running = useChatStore((state) => state.running);
  const status = useChatStore((state) => state.status);
  const questions = useChatStore((state) => state.questions);
  const approvals = useChatStore((state) => state.approvals);
  const progress = todoProgress(todos);
  const attention = attentionOf(questions, approvals);
  const state =
    attention.questions > 0
      ? { tone: "text-warning", icon: "question" as const, text: `질문 ${attention.questions}개에 답을 기다리는 중` }
      : attention.approvals > 0
        ? { tone: "text-warning", icon: "approvalNeeded" as const, text: `승인 ${attention.approvals}건 대기 중` }
        : running
          ? { tone: "text-fg", icon: "spinner" as const, text: status ?? "응답 중" }
          : null;
  return (
    <Section title="진행 상황" aside={progress.total > 0 ? `${progress.done}/${progress.total}` : undefined}>
      {state && (
        <p className={cn("flex items-center gap-2 text-callout", state.tone)} role="status">
          <Icon concept={state.icon} size={12} className={cn(state.icon === "spinner" && "animate-spin")} />
          <span className="truncate">{state.text}</span>
        </p>
      )}
      {progress.total > 0 ? (
        <>
          {/* 아래 컨텍스트 막대처럼 카드 폭: 상태 바용 48px이면 다 끝나도(2/2) 밑줄처럼 보였음 */}
          <Meter
            percent={progress.percent}
            level="normal"
            label={`작업 ${progress.total}개 중 ${progress.done}개 완료`}
            className="w-full"
          />
          <ul aria-label="남은 작업" className="flex flex-col gap-px">
            {todos.map((todo, index) => (
              <li
                key={`${index}:${todo.content}`}
                className={cn("flex items-start gap-2 text-callout", todoTextClass(todo.status))}
              >
                <TodoStatusMark status={todo.status} className="mt-1" />
                <span className="sr-only">
                  {todo.status === "completed" ? "완료" : todo.status === "in_progress" ? "진행 중" : "대기"}
                </span>
                <span className="min-w-0 break-words">{todo.content}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        !state && <Empty>Claude가 작업 목록을 만들면 여기에 표시됩니다.</Empty>
      )}
    </Section>
  );
};

// 사용 중인 항목 색 (순서대로): 상태색(warning·success·danger)은 "임박·정상"으로 읽히므로 쓰지 않음 (DS 3.5)
const USED_FILL = ["bg-accent", "bg-info", "bg-fg-secondary", "bg-fg-tertiary"];
const fillOf = (kind: string, usedIndex: number): string =>
  kind === "free"
    ? "bg-separator"
    : kind === "buffer"
      ? "bg-separator-strong"
      : (USED_FILL[usedIndex] ?? "bg-fg-tertiary");

// 컨텍스트: /context 구성 (턴이 끝날 때마다 다시 받음) + 이 대화 토큰·비용
const ContextSection: React.FC<{ readonly load: () => Promise<ContextBreakdown | null> }> = ({ load }) => {
  const sessionId = useChatStore((state) => state.session?.id ?? null);
  // 마지막으로 끝난 턴이 바뀌면 다시 받음 (뒤에서 찾아 스트리밍 중에도 가볍게)
  const ended = useChatStore((state) => state.turns.findLast((turn) => turn.end !== null)?.id ?? null);
  const totals = useSessionTotals();
  // 비용 이름은 로그인 방식에 맞춤 (구독은 청구되지 않는 API 환산값)
  const costLabel = COST_LABEL[useBillingStore((state) => state.mode)];
  const query = useQuery({
    queryKey: ["contextUsage", sessionId, ended],
    queryFn: load,
    enabled: sessionId !== null,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const breakdown = query.data ?? null;
  const shares = useMemo(() => (breakdown ? contextShares(breakdown) : []), [breakdown]);
  const colored = useMemo(() => {
    const used = shares.filter((share) => share.kind === "used");
    return shares.map((share) => ({ ...share, fill: fillOf(share.kind, used.indexOf(share)) }));
  }, [shares]);
  const percent = breakdown ? Math.round(breakdown.percentage) : null;
  return (
    <Section
      title="컨텍스트"
      aside={breakdown ? `${formatTokens(breakdown.totalTokens)} / ${formatTokens(breakdown.maxTokens)}` : undefined}
      actions={
        sessionId ? (
          <IconButton
            icon="restart"
            label="다시 계산"
            loading={query.isFetching}
            onClick={() => void query.refetch()}
          />
        ) : undefined
      }
    >
      {breakdown && percent !== null ? (
        <>
          <p
            className={cn(
              "text-headline numeric",
              contextLevelOf(percent) === "danger"
                ? "text-danger"
                : contextLevelOf(percent) === "warning"
                  ? "text-warning"
                  : "text-fg",
            )}
          >
            {percent}% 사용됨
          </p>
          <div
            role="img"
            aria-label={`컨텍스트 ${percent}% 사용`}
            className="flex h-2 w-full overflow-hidden rounded-full bg-separator"
          >
            {colored
              .filter((share) => share.kind !== "free")
              .map((share) => (
                <span key={share.name} className={share.fill} style={{ width: `${share.share}%` }} />
              ))}
          </div>
          <ul aria-label="컨텍스트 구성" className="flex flex-col gap-px">
            {colored.map((share) => (
              <li key={share.name} className="flex items-center gap-2 text-callout">
                <span aria-hidden className={cn("size-4 shrink-0 rounded-xs", share.fill)} />
                {/* 원문 분류 이름은 툴팁 (/context 출력과 대조) */}
                <span className="min-w-0 flex-1 truncate text-fg" title={share.name}>
                  {contextCategoryLabel(share.name)}
                </span>
                <span className="text-fg-secondary numeric">{formatTokens(share.tokens)}</span>
                <span className="w-(--overview-share-w) text-right text-fg-secondary numeric">
                  {share.share.toFixed(1)}%
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <Empty>
          {sessionId ? (
            query.isFetching ? (
              <DelayedLoading>계산 중…</DelayedLoading>
            ) : (
              "구성을 읽지 못했습니다."
            )
          ) : (
            "대화를 시작하면 표시됩니다."
          )}
        </Empty>
      )}
      {(totals.inputTokens > 0 || totals.costUsd > 0) && (
        <dl className="mt-1 grid grid-cols-(--overview-stat-grid) gap-x-stack-md border-t border-separator pt-2 text-callout">
          <dt className="text-fg-secondary">입력 토큰</dt>
          <dd className="text-right numeric">{formatTokens(totals.inputTokens)}</dd>
          <dt className="text-fg-secondary">출력 토큰</dt>
          <dd className="text-right numeric">{formatTokens(totals.outputTokens)}</dd>
          <dt className="text-fg-secondary">캐시 읽기</dt>
          <dd className="text-right numeric">{formatTokens(totals.cacheReadTokens)}</dd>
          <dt className="text-fg-secondary">{costLabel}</dt>
          <dd className="text-right numeric">{formatCost(totals.costUsd)}</dd>
        </dl>
      )}
    </Section>
  );
};

// 실행 중인 작업이 있으면 1초마다 다시 그림 (경과 시간)
const useNow = (ticking: boolean): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = ticking ? setInterval(() => setNow(Date.now()), 1000) : undefined;
    return () => clearInterval(timer);
  }, [ticking]);
  return now;
};

const KIND_ICON: Readonly<Record<Job["kind"], IconConcept>> = {
  bash: "terminalCommand",
  agent: "subagent",
  other: "backgroundTask",
};

const JobItem: React.FC<{ readonly job: Job; readonly now: number; readonly onStop: (taskId: string) => void }> = ({
  job,
  now,
  onStop,
}) => {
  const running = job.status === "running";
  // 끝난 명령의 요약은 CLI 영어 문장('Background command "…" completed (exit code 0)')이라 상태 이름으로 대신
  // (명령은 제목에 이미 있음, 작업 탭과 같은 말). 서브에이전트 요약은 Claude가 쓴 결과 한 줄이라 그대로
  const detail = running ? (job.progress ?? job.lastTool) : job.kind === "bash" ? null : job.summary;
  return (
    <li data-component="OverviewJob" data-status={job.status} className="flex items-start gap-2">
      <span
        aria-hidden
        className={cn(
          // 작업 탭과 같은 8px 점 (DS 11.22), 제목 줄 가운데에
          "mt-2 size-2 shrink-0 rounded-full",
          running ? "bg-success" : job.status === "failed" ? "bg-danger" : "bg-fg-tertiary",
        )}
      />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center gap-1 text-callout text-fg">
          <Icon concept={KIND_ICON[job.kind]} size={12} className="shrink-0 text-fg-secondary" />
          <span className="min-w-0 truncate">{job.description}</span>
        </span>
        {/* 작업 탭과 같은 조각 (jobMetaOf) + 진행·결과 한 줄 */}
        <span className="truncate text-caption text-fg-secondary numeric">
          {[...jobMetaOf(job, now), ...(detail ? [detail] : [])].join(" · ")}
        </span>
      </span>
      {running && (
        <IconButton icon="stop" label="중지" ariaLabel={`${job.description} 중지`} onClick={() => onStop(job.taskId)} />
      )}
    </li>
  );
};

// 백그라운드 작업: Bash 명령·서브에이전트 (실행 중이 위)
const JobsSection: React.FC<{ readonly onStop: (taskId: string) => void; readonly onShowJobs: () => void }> = ({
  onStop,
  onShowJobs,
}) => {
  const all = useChatStore((state) => state.jobs);
  const jobs = useMemo(
    () =>
      visibleJobs(all).toSorted(
        (a, b) => Number(b.status === "running") - Number(a.status === "running") || b.startedAt - a.startedAt,
      ),
    [all],
  );
  const running = jobs.filter((job) => job.status === "running").length;
  const now = useNow(running > 0);
  return (
    <Section
      title="백그라운드 작업"
      // "실행 중 0" 대신 다 끝났으면 끝난 수 (0은 "확인했더니 없음"이 아니라 소음, P5)
      aside={jobs.length > 0 ? (running > 0 ? `실행 중 ${running}` : `${jobs.length}개 끝남`) : undefined}
      actions={<IconButton icon="panelBottom" label="작업 탭에서 보기" onClick={onShowJobs} />}
    >
      {jobs.length > 0 ? (
        <ul aria-label="백그라운드 작업" className="flex flex-col gap-stack-xs">
          {jobs.map((job) => (
            <JobItem key={job.taskId} job={job} now={now} onStop={onStop} />
          ))}
        </ul>
      ) : (
        <Empty>{JOBS_EMPTY}</Empty>
      )}
    </Section>
  );
};

const OutputItem: React.FC<{
  readonly output: Output;
  readonly onOpenFile: (path: ProjectPath) => void;
  readonly onOpenInBrowser: (target: string) => void;
}> = ({ output, onOpenFile, onOpenInBrowser }) => (
  <li data-component="OverviewOutput" className="flex items-center gap-2">
    {/* 앞 아이콘은 파일 종류 (탐색기·검색 결과와 같은 아이콘). 행동 아이콘(브라우저에서 열기)은 끝 버튼에만 — HTML 행에 같은 화살표가 둘이었음 */}
    <FileIcon quiet name={output.name} isDir={false} expanded={false} />
    <button
      type="button"
      disabled={output.path === null}
      title={output.target}
      onClick={() => output.path && onOpenFile(output.path)}
      className="flex min-w-0 flex-1 items-baseline gap-2 rounded-xs text-left hover:underline focus-visible:outline-2 focus-visible:outline-accent disabled:no-underline"
    >
      <span className="min-w-0 truncate text-callout text-fg">{output.name}</span>
      {output.dir && <PathText path={output.dir} className="min-w-0 flex-1 font-mono text-caption text-fg-tertiary" />}
    </button>
    {/* 만듦은 Git Added와 같은 초록 계열 (DS 3.6, 액센트는 행동형에만 11.2), 수정은 조용한 중립 */}
    <Badge tone={output.kind === "created" ? "success" : "neutral"}>
      {output.kind === "created" ? "만듦" : "수정"}
    </Badge>
    {/* 브라우저로는 프로젝트 안 HTML만 열 수 있음 */}
    {output.html && output.path !== null && (
      <IconButton
        icon="openInBrowser"
        label="브라우저에서 열기"
        ariaLabel={`${output.name} 브라우저에서 열기`}
        onClick={() => onOpenInBrowser(output.target)}
      />
    )}
  </li>
);

// 결과물: 이 대화에서 만든·고친 파일 (HTML은 바로 브라우저로)
const OutputsSection: React.FC<{
  readonly root: string;
  readonly onOpenFile: (path: ProjectPath) => void;
  readonly onOpenInBrowser: (target: string) => void;
}> = ({ root, onOpenFile, onOpenInBrowser }) => {
  const turns = useChatStore((state) => state.history?.parked?.turns ?? state.turns);
  const outputs = useMemo(() => sortOutputs(outputsOf(turns, root)), [turns, root]);
  const created = outputs.filter((output) => output.kind === "created").length;
  return (
    <Section
      title="결과물"
      // 0인 쪽은 생략 (변경 줄 수의 "−0" 생략과 같은 규칙)
      aside={
        outputs.length > 0
          ? [
              ...(created > 0 ? [`만듦 ${created}`] : []),
              ...(outputs.length > created ? [`수정 ${outputs.length - created}`] : []),
            ].join(" · ")
          : undefined
      }
    >
      {outputs.length > 0 ? (
        <ul aria-label="결과물" data-icon-zone="pointer" className="flex flex-col gap-1">
          {outputs.map((output) => (
            <OutputItem key={output.target} output={output} onOpenFile={onOpenFile} onOpenInBrowser={onOpenInBrowser} />
          ))}
        </ul>
      ) : (
        <Empty>Claude가 이 대화에서 만들거나 고친 파일이 여기에 표시됩니다.</Empty>
      )}
    </Section>
  );
};

/**
 * 대화 개요 패널 (M0-S15): 진행 상황 · 컨텍스트 · 백그라운드 작업 · 결과물을 한 열에
 * 긴 대화 숨김으로 창 밖에 있는 턴의 결과물은 보이지 않음
 */
export const OverviewPanel: React.FC<OverviewPanelProps> = ({
  root,
  loadContext,
  onOpenFile,
  onOpenInBrowser,
  onStopJob,
  onShowJobs,
}) => (
  <div data-component="OverviewPanel" className="flex min-h-0 flex-1 flex-col">
    <header className="flex h-bar-md shrink-0 items-center pl-inset-panel text-caption font-semibold text-fg-secondary">
      대화 개요
    </header>
    <div className="flex min-h-0 flex-1 flex-col gap-stack-sm overflow-y-auto px-inset-panel pb-inset-panel">
      <ProgressSection />
      <ContextSection load={loadContext} />
      <JobsSection onStop={onStopJob} onShowJobs={onShowJobs} />
      <OutputsSection root={root} onOpenFile={onOpenFile} onOpenInBrowser={onOpenInBrowser} />
    </div>
  </div>
);

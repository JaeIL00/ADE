import { memo, useEffect, useMemo, useState } from "react";
import { useLayoutStore } from "../../stores/layout.mts";
import { runningProcessOf, useTerminalStore } from "../../stores/terminal.mts";
import { type ChatTool, type ToolHook, blockedByHook, useChatStore } from "../../stores/chat.mts";
import { cn } from "../../lib/cn.mts";
import { DiffPreview, DiffStat } from "./DiffPreview.tsx";
import { toolDiff } from "./line-diff.mts";
import { type ToolTone, ToolLine } from "./ToolLine.tsx";
import { isHtmlPath, projectPathOf } from "#shared/domain/html-preview.mts";
import { OpenInBrowserButton } from "./OpenInBrowserButton.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Badge } from "../../components/ui/Badge.tsx";
import { Icon } from "../../theme/icons.tsx";
import { backgroundOutputOf, subagentStatOf, subagentStatText } from "#shared/domain/jobs.mts";
import { useTurnActions } from "./turn-actions.mts";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { copyText } from "../../lib/clipboard.mts";
import { useStaleDismissStore, useTscMismatch } from "../diagnostics/stale-diagnostics.mts";
import { autoRestartText, useTsAutoRestartStore } from "../diagnostics/ts-auto-restart.mts";
import { useJobLocalUrl } from "../bottom-panel/use-job-url.mts";
import { hookDurationText, isSlowHook, passedHooksText } from "./hook-lines.mts";

// 명령 출력 최대 줄 수 (목업: 20줄, 넘으면 전체 보기)
const OUTPUT_LINES = 20;

// 위험도 표시 (DS 10.4): 헤더 아이콘 배지 색, R3만 카드 테두리(2px)까지 강조. R1은 diff 색이 신호라 중립
const TONE: Readonly<Record<ChatTool["risk"], ToolTone | undefined>> = {
  R0: undefined,
  R1: "neutral",
  R2: "warning",
  R3: "danger",
};

const Output: React.FC<{ readonly text: string; readonly failed: boolean }> = ({ text, failed }) => {
  const [expanded, setExpanded] = useState(false);
  const lines = useMemo(() => text.split("\n"), [text]);
  const shown = expanded ? lines : lines.slice(0, OUTPUT_LINES);
  return (
    <div className="flex flex-col">
      <pre
        className={cn(
          "overflow-x-auto px-inset-card font-mono text-code whitespace-pre-wrap",
          failed ? "text-danger" : "text-fg-secondary",
        )}
      >
        {shown.join("\n")}
      </pre>
      {lines.length > OUTPUT_LINES && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="self-start px-inset-card text-caption text-accent hover:underline"
        >
          {expanded ? "접기" : `전체 보기 (${lines.length}줄)`}
        </button>
      )}
    </div>
  );
};

// 성공한 작성·편집 도구의 HTML 경로 (브라우저로 열기 버튼, 아니면 null)
const htmlTargetOf = (entry: ChatTool): string | null =>
  (entry.tool.kind === "write" || entry.tool.kind === "edit") &&
  entry.result !== null &&
  !entry.result.isError &&
  isHtmlPath(entry.tool.path)
    ? entry.tool.path
    : null;

// 카드 본문: 변경은 diff, 실행은 명령 + 출력 (승인 카드에서도 사용)
export const ToolPreview: React.FC<{ readonly entry: ChatTool }> = ({ entry }) => {
  const tool = entry.tool;
  const result = entry.result;
  const background = result !== null && !result.isError && backgroundOutputOf(result.text) !== null;
  // 줄 diff는 도구 입력이 바뀔 때만 다시 계산 (결과가 도착해 다시 그려져도 그대로)
  const diff = useMemo(() => toolDiff(tool), [tool]);
  // 적용된 변경만 검토 열에 있음 (승인 대기·실행 중 diff는 아직 제안)
  const actions = useTurnActions();
  const reviewPath =
    actions?.repo && result !== null && !result.isError && (tool.kind === "edit" || tool.kind === "write")
      ? projectPathOf(tool.path, actions.root)
      : null;
  // 거부·중단: 일어나지 않은 변경의 diff·출력 대신 명령과 사유만 (결정 당시 내용은 승인 카드에서 봤음)
  return entry.declined ? (
    (tool.kind === "bash" || entry.declined.reason) && (
      <div className="flex flex-col gap-1">
        {tool.kind === "bash" && (
          <pre className="overflow-x-auto px-inset-card font-mono text-code text-fg-tertiary">
            <span className="select-none">$ </span>
            {tool.command}
          </pre>
        )}
        {entry.declined.reason && (
          <p className="px-inset-card text-callout text-fg-secondary">사유: {entry.declined.reason}</p>
        )}
      </div>
    )
  ) : diff ? (
    <DiffPreview lines={diff} onOpenReview={reviewPath ? () => actions?.review(reviewPath) : undefined} />
  ) : tool.kind === "bash" ? (
    <div className="flex flex-col gap-1">
      <pre className="overflow-x-auto px-inset-card font-mono text-code text-fg">
        <span className="text-fg-tertiary select-none">$ </span>
        {tool.command}
      </pre>
      {result && background ? (
        // CLI의 "running in background with ID … written to /tmp/…" 대신 사람이 읽는 말 + 작업 탭 (출력은 거기서)
        <BackgroundNote toolUseId={entry.toolUseId} resultText={result.text} />
      ) : (
        // 훅이 막았으면 CLI의 오류 문구(훅 줄과 같은 이유)는 되풀이하지 않음
        result && result.text && !blockedByHook(entry) && <Output text={result.text} failed={result.isError} />
      )}
    </div>
  ) : result && !blockedByHook(entry) ? (
    <Output text={result.text} failed={result.isError} />
  ) : null;
};

// 백그라운드로 실행한 명령 (목업 14-09): 사람이 읽는 말 + 작업 탭, 개발 서버면 주소가 나오는 대로 포트 링크(실행 중에만)
const BackgroundNote: React.FC<{ readonly toolUseId: string; readonly resultText: string }> = ({
  toolUseId,
  resultText,
}) => {
  const actions = useTurnActions();
  const taskId = backgroundOutputOf(resultText)?.taskId ?? null;
  const job = useChatStore((state) =>
    state.jobs.find((item) => item.toolUseId === toolUseId || (taskId !== null && item.taskId === taskId)),
  );
  const url = useJobLocalUrl(job, actions?.jobOutput);
  return (
    <p data-component="BackgroundNote" className="flex items-center gap-2 px-inset-card text-callout text-fg-secondary">
      <Icon concept="backgroundTask" size={12} />
      {/* 지금 상태는 작업 탭에서 (작업이 끝나도 카드 문구가 거짓이 되지 않게 지난 사실로) */}
      백그라운드로 실행함
      {actions?.showJobs && (
        <button type="button" onClick={actions.showJobs} className="text-accent hover:underline">
          작업 탭에서 보기
        </button>
      )}
      {url && (
        <a
          data-component="BackgroundUrl"
          href={url}
          target="_blank"
          rel="noreferrer"
          className="ml-auto font-mono text-caption text-link hover:underline"
        >
          {url.replace(/^https?:\/\//, "")}
        </a>
      )}
    </p>
  );
};

// 훅 결과 한 줄 (CH-15): 문제(막음·실패)는 하나씩 이유와 함께, 통과는 한 줄로 묶음 (모든 도구에 훅을 건 환경에서 소음이 되지 않게)
const HookLines: React.FC<{ readonly hooks: readonly ToolHook[] }> = ({ hooks }) => {
  const problems = hooks.filter((hook) => hook.outcome === "blocked" || hook.outcome === "error");
  // 느린 훅은 따로 경고 줄 (목업 14-10: 도구마다 기다리게 되는 시간 — 반복되면 설정의 hooks 확인), 나머지는 한 줄로
  const slow = hooks.filter(isSlowHook);
  const passed = hooks.filter((hook) => hook.outcome === "success" && !isSlowHook(hook));
  const passedText = passedHooksText(hooks);
  return (
    <div data-component="HookLines" className="flex flex-col gap-px px-inset-card text-caption">
      {problems.map((hook, index) => (
        <p
          key={`${hook.name}-${index}`}
          className={cn("flex min-w-0 items-center gap-1", hook.outcome === "blocked" ? "text-danger" : "text-warning")}
          title={hook.detail ?? undefined}
        >
          <Icon concept={hook.outcome === "blocked" ? "blocked" : "warning"} size={12} className="shrink-0" />
          <span className="shrink-0 font-semibold">{hook.outcome === "blocked" ? "hook이 막음" : "hook 실패"}</span>
          <span className="shrink-0">· {hook.name}</span>
          {hook.detail && <span className="min-w-0 truncate text-fg-secondary">— {hook.detail.split("\n")[0]}</span>}
        </p>
      ))}
      {slow.map((hook, index) => (
        <p
          key={`slow-${hook.name}-${index}`}
          data-component="SlowHookLine"
          className="flex min-w-0 items-center gap-1 text-warning"
          title="1초 이상 걸렸습니다. 도구마다 반복되면 settings.json의 hooks에서 원인을 확인하세요."
        >
          <Icon concept="warning" size={12} className="shrink-0" />
          <span className="shrink-0 font-semibold">느린 hook</span>
          <span className="min-w-0 truncate">· {hook.name}</span>
          <span className="shrink-0 numeric">· {hookDurationText(hook.durationMs ?? 0)}</span>
        </p>
      ))}
      {passedText && (
        <p className="flex items-center gap-1 text-fg-tertiary" title={passed.map((hook) => hook.name).join("\n")}>
          <Icon concept="hook" size={12} />
          <span className="numeric">{passedText}</span>
        </p>
      )}
    </div>
  );
};

// tsc 결과와 에디터 진단이 다름 (TS-06, 목업 15-02 ①): 대화에도 한 줄로 남겨 원인을 따라갈 수 있게
const DiagnosticsMismatchLine: React.FC<{ readonly toolUseId: string }> = ({ toolUseId }) => {
  const staleDismissApi = useStaleDismissStore.useApi();
  const mismatch = useTscMismatch();
  const actions = useTurnActions();
  return (
    mismatch?.toolUseId === toolUseId && (
      <p
        data-component="DiagnosticsMismatchLine"
        className="flex items-center gap-2 px-inset-card text-caption text-warning"
      >
        <Icon concept="warning" size={12} />
        <span>
          tsc 오류 {mismatch.tsc}개 · 에디터 {mismatch.editor}개 — 진단이 오래되었을 수 있습니다
        </span>
        {actions?.restartTs && (
          <button
            type="button"
            onClick={() => {
              staleDismissApi.getState().dismiss(toolUseId);
              actions.restartTs?.();
            }}
            className="text-accent hover:underline"
          >
            TS 서버 재시작
          </button>
        )}
      </p>
    )
  );
};

// 이 도구가 바꾼 설정 파일로 TS 서버가 저절로 다시 시작됨 (목업 15-08): 진단이 흐려지고 바뀌는 이유를 대화에서 따라갈 수 있게
// 진행 중엔 회전 아이콘과 바뀐 파일, 끝나면 걸린 시간과 전후 오류 수 (hook 줄과 같은 caption 한 줄)
const TsAutoRestartLine: React.FC<{ readonly toolUseId: string }> = ({ toolUseId }) => {
  const entry = useTsAutoRestartStore((state) => state.entries[toolUseId]);
  return (
    entry && (
      <p
        data-component="TsAutoRestartLine"
        data-state={entry.done ? "done" : "running"}
        role="status"
        className={cn(
          "flex items-center gap-1 px-inset-card text-caption",
          entry.done ? "text-fg-tertiary" : "text-fg-secondary",
        )}
      >
        <Icon
          concept={entry.done ? "resultSuccess" : "restart"}
          size={12}
          className={cn("shrink-0", !entry.done && "animate-spin")}
        />
        <span className="numeric">{autoRestartText(entry)}</span>
      </p>
    )
  );
};

// 명령 복사 표시가 "복사됨"에 머무는 시간 (ms)
const COPIED_MS = 1500;

// Bash 카드 머리 줄 동작 (TM-05·목업 09): 명령 복사 · 터미널에서 다시 실행. 카드 hover·포커스 때만 보임
// 숨길 때는 폭을 0으로 (투명만 하면 빈자리 때문에 상태 표시가 카드 가운데 뜸), 버튼은 그대로 Tab으로 닿음
const CommandActions: React.FC<{
  readonly command: string;
  readonly running: boolean;
  readonly sourceId: string;
}> = ({ command, running, sourceId }) => {
  const actions = useTurnActions();
  const [copied, setCopied] = useState(false);
  const copy = (): void =>
    void copyText(command).then((ok) => {
      setCopied(ok);
      ok && setTimeout(() => setCopied(false), COPIED_MS);
    });
  return (
    <div
      data-component="CommandActions"
      className="flex w-0 shrink-0 items-center gap-1 overflow-hidden opacity-0 group-focus-within/tool:w-auto group-focus-within/tool:opacity-100 group-hover/tool:w-auto group-hover/tool:opacity-100"
    >
      <IconButton icon={copied ? "checked" : "copy"} label={copied ? "복사됨" : "명령 복사"} onClick={copy} />
      {actions?.runInTerminal && (
        <Button
          size="sm"
          variant="plain"
          disabled={running}
          // 실행 중에도 포커스·툴팁은 받아 왜 막혔는지 보이게
          focusableWhenDisabled
          title={running ? "Claude가 실행 중입니다." : `${command}\n실행 위치: ${actions.root}`}
          onClick={() => actions.runInTerminal?.(command, sourceId)}
        >
          <Icon concept="terminalCommand" size={12} />
          터미널에서 다시 실행
        </Button>
      )}
    </div>
  );
};

// 터미널에서 다시 실행한 카드 아래 한 줄 (목업 09-06): 어느 탭에서 돌고 있는지 + 누르면 그 탭으로 (탭을 닫으면 사라짐)
const RerunLink: React.FC<{ readonly sourceId: string }> = ({ sourceId }) => {
  const terminalApi = useTerminalStore.useApi();
  const layoutApi = useLayoutStore.useApi();
  // 같은 카드를 여러 번 다시 실행했으면 가장 최근 탭
  const tab = useTerminalStore((state) => state.tabs.findLast((item) => item.sourceId === sourceId));
  const index = useTerminalStore((state) => state.tabs.findLastIndex((item) => item.sourceId === sourceId));
  const name = tab ? (tab.customName ?? tab.label ?? `${tab.shell} ${index + 1}`) : null;
  const running = tab ? runningProcessOf(tab) !== null : false;
  return tab && name ? (
    <button
      type="button"
      data-component="RerunLink"
      onClick={() => {
        terminalApi.getState().activate(tab.terminalId);
        layoutApi.getState().dispatch({ type: "bottomTab", tab: "terminal", reveal: true });
      }}
      className="mx-inset-card mb-2 flex items-center gap-1 self-start text-caption text-link hover:underline"
    >
      <Icon concept="terminalCommand" size={12} className="shrink-0" />
      {running ? `${name} 탭에서 실행 중` : `${name} 탭에서 실행함`}
    </button>
  ) : null;
};

// 실행 중이면 1초마다 다시 그림 (경과 시간)
const useTicking = (ticking: boolean): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = ticking ? setInterval(() => setNow(Date.now()), 1000) : undefined;
    return () => clearInterval(timer);
  }, [ticking]);
  return now;
};

// 서브에이전트 카드 머리 줄 (목업 14-16): 종류 캡슐 + "도구 N회 · 경과" — 실행 중엔 작업 목록에서, 끝나면 카드에 남긴 통계로
const SubagentStatLine: React.FC<{ readonly entry: ChatTool; readonly type: string }> = ({ entry, type }) => {
  const job = useChatStore((state) => state.jobs.find((item) => item.toolUseId === entry.toolUseId) ?? null);
  const now = useTicking(job !== null && job.endedAt === null);
  const stat = job ? subagentStatOf(job, now) : (entry.subagent ?? null);
  return (
    <span data-component="SubagentStat" className="flex shrink-0 items-center gap-2">
      {type && <Badge tone="neutral">{type}</Badge>}
      {stat && <span className="text-caption text-fg-tertiary numeric">{subagentStatText(stat)}</span>}
    </span>
  );
};

/**
 * 도구 카드 (M2-09, DS 10.4): R0는 한 줄, R1은 diff 펼침, R2는 명령 + 출력, R3는 danger 테두리
 * 위험도는 헤더 아이콘 배지 색으로 (왼쪽 막대 대신)
 * 실패하면 헤더 끝에 실패 라벨, 테두리는 위험도 색 유지
 */
export const ToolCard = memo<{
  readonly entry: ChatTool;
  // 승인 대기 중이면 미리보기 대신 한 줄 안내 (diff는 승인 카드에만)
  readonly pendingApproval?: boolean;
  // 실행 중인 Bash·서브에이전트: 턴을 기다리게 하지 않고 백그라운드로 (M0-S15)
  readonly onBackground?: (() => void) | undefined;
  // 간결히 보기에서 펼친 레인: 머리 줄만 보이고 누르면 본문 (도구가 많아도 제목으로 훑음)
  readonly collapsible?: boolean;
  readonly children?: React.ReactNode;
}>(({ entry, pendingApproval = false, onBackground, collapsible = false, children }) => {
  const [open, setOpen] = useState(!collapsible);
  const html = htmlTargetOf(entry);
  // diff를 보이는 카드면 바뀐 줄 수를 머리 줄에 (승인 대기·거부는 diff가 없으니 수도 없음)
  const diff = useMemo(() => toolDiff(entry.tool), [entry.tool]);
  const showsDiff = diff !== null && !pendingApproval && !entry.declined && entry.risk !== "R0";
  const hooks = entry.hooks && entry.hooks.length > 0 ? <HookLines hooks={entry.hooks} /> : null;
  return entry.risk === "R0" && !children ? (
    hooks ? (
      <div className="flex flex-col">
        <ToolLine entry={entry} />
        {hooks}
      </div>
    ) : (
      <ToolLine entry={entry} />
    )
  ) : (
    <section
      data-component="ToolCard"
      data-risk={entry.risk}
      className={cn(
        "group/tool flex flex-col gap-2 overflow-hidden rounded-lg border bg-surface-raised py-2",
        entry.risk === "R3" ? "border-2 border-danger" : "border-separator",
      )}
    >
      <div className="flex items-center gap-1 px-inset-card">
        {collapsible && (
          <button
            type="button"
            aria-expanded={open}
            aria-label={open ? "접기" : "자세히 보기"}
            onClick={() => setOpen((value) => !value)}
            className="flex size-control-mini shrink-0 items-center justify-center rounded-xs text-fg-secondary hover:bg-hover hover:text-fg"
          >
            <Icon
              concept="expand"
              size={12}
              className={cn("transition-transform duration-(--duration-fast) ease-standard", open && "rotate-90")}
            />
          </button>
        )}
        <div
          className={cn("min-w-0 flex-1", collapsible && "cursor-pointer")}
          data-expand-toggle={collapsible || undefined}
          // 제목을 눌러도 펼침 (경로 열기 등 안쪽 버튼은 제외). 키보드는 앞의 펼침 버튼으로
          onClick={
            collapsible
              ? (event) => (event.target as HTMLElement).closest("button") || setOpen((value) => !value)
              : undefined
          }
        >
          <ToolLine
            entry={entry}
            tone={TONE[entry.risk]}
            waiting={pendingApproval}
            stat={
              showsDiff ? (
                <DiffStat lines={diff} removedUnknown={entry.overwrite === true} />
              ) : entry.tool.kind === "task" ? (
                <SubagentStatLine entry={entry} type={entry.tool.subagentType} />
              ) : undefined
            }
          />
        </div>
        {/* 묻지 않고 실행된 위험 명령의 흔적 (목업 06-10b): 전체 허용 모드에서도 무엇이 승인 없이 돌았는지 남김 */}
        {entry.unapproved && (
          <Badge tone="danger" data-component="UnapprovedBadge" className="font-semibold">
            승인 없이 실행됨
          </Badge>
        )}
        {entry.tool.kind === "bash" && !pendingApproval && !entry.declined && (
          <CommandActions command={entry.tool.command} running={entry.result === null} sourceId={entry.toolUseId} />
        )}
        {html && <OpenInBrowserButton target={html} name={html.split("/").at(-1) ?? html} />}
        {onBackground && (
          <Button size="sm" variant="plain" onClick={onBackground} data-component="BackgroundButton">
            <Icon concept="backgroundTask" size={12} />
            백그라운드로
          </Button>
        )}
      </div>
      {pendingApproval ? (
        <p className="px-inset-card text-callout text-fg-secondary">승인 대기 · 입력창 위에서 결정하세요</p>
      ) : (
        open && entry.risk !== "R0" && <ToolPreview entry={entry} />
      )}
      {open && (
        <>
          {hooks}
          <TsAutoRestartLine toolUseId={entry.toolUseId} />
          {entry.tool.kind === "bash" && <DiagnosticsMismatchLine toolUseId={entry.toolUseId} />}
          {entry.tool.kind === "bash" && <RerunLink sourceId={entry.toolUseId} />}
          {children}
        </>
      )}
    </section>
  );
});
ToolCard.displayName = "ToolCard";

import { useEffect, useMemo, useRef, useState } from "react";
import { useChatScope } from "../../stores/scope.mts";
import { onChatEvent } from "../../ipc/main-events.mts";
import type { ApprovalDecision } from "#shared/domain/agent.mts";
import type { ToolUseId } from "#shared/domain/brand.mts";
import type { ToolCall } from "#shared/domain/tool.mts";
import { Button } from "../../components/ui/Button.tsx";
import { ProtectedBranchNotice } from "./ProtectedBranchNotice.tsx";
import { cn } from "../../lib/cn.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { isChord } from "../../lib/keys.mts";
import { useFocusFallbackOnEnd } from "../../lib/focus-fallback.mts";
import { requestComposerFocus } from "../../stores/composer-focus.mts";
import { focusIsInChat } from "./chat-focus.mts";
import { PendingHint } from "./PendingHint.tsx";
import type { ChatApproval } from "../../stores/chat.mts";
import { Icon, type IconConcept } from "../../theme/icons.tsx";
import { Markdown } from "./Markdown.tsx";
import { ToolPreview } from "./ToolCard.tsx";
import { DiffStat } from "./DiffPreview.tsx";
import { toolDiff } from "./line-diff.mts";
import { PathText } from "../../components/ui/PathText.tsx";
import { projectPathOf } from "#shared/domain/html-preview.mts";
import { useTurnActions } from "./turn-actions.mts";
import { Tooltip } from "../../components/ui/Tooltip.tsx";
import { ruleLabel } from "#shared/domain/permission-rules.mts";
import { describeTool } from "./tool-summary.mts";
import { OTHER_TITLE, ownWording } from "./approval-wording.mts";
import { PERMISSION_LABEL } from "../settings/settings-model.mts";
import { approvalQueue } from "./approval-queue.mts";
import { destructiveParts, type TextRange } from "#shared/domain/destructive.mts";
import type { BranchActions as GitBranchActions } from "../git/use-branch-actions.mts";

// 보호 브랜치 경고의 새 브랜치 만들기 (제안 이름 + 브랜치 메뉴와 같은 명령)
export type BranchActions = {
  readonly suggestion: string;
  readonly ops: GitBranchActions;
};

// SDK 기본 도구의 승인 제목

// 대상만으로 충분한 도구 (주소·검색어) — 그 밖의 MCP·모르는 도구는 인자를 함께 보임
const TARGET_ONLY = new Set(["WebFetch", "WebSearch", "Skill"]);

// 인자 미리보기 (최대 줄 수): MCP는 앱 밖에서 일을 하므로 무엇을 넘기는지가 판단의 핵심
const ARGS_PREVIEW_LINES = 6;
const argsPreview = (input: Readonly<Record<string, unknown>>): string | null => {
  const lines = Object.keys(input).length === 0 ? [] : JSON.stringify(input, null, 2).split("\n");
  return lines.length === 0
    ? null
    : lines.length > ARGS_PREVIEW_LINES
      ? [...lines.slice(0, ARGS_PREVIEW_LINES), "…"].join("\n")
      : lines.join("\n");
};

// 사람이 읽는 제목 (DS 11.9)
const titleOf = (tool: ToolCall, overwrite = false, destructive = false): string => {
  switch (tool.kind) {
    case "edit":
      return "파일을 수정하려고 합니다";
    // Write는 새 파일 만들기와 기존 파일 통째로 바꾸기가 다름 (덮어쓰면 지금 내용이 사라짐)
    case "write":
      return overwrite ? "파일을 덮어쓰려고 합니다" : "새 파일을 만들려고 합니다";
    case "bash":
      return destructive ? "되돌릴 수 없는 명령을 실행하려고 합니다" : "명령을 실행하려고 합니다";
    case "mcp":
      return "MCP 도구를 실행하려고 합니다";
    // 내부 도구 이름 대신 하려는 일 (DN과 같은 원칙), 무엇을 하는지는 아래 대상 줄
    case "other":
      return OTHER_TITLE[tool.name] ?? "도구를 실행하려고 합니다";
    default:
      return "도구를 쓰려고 합니다";
  }
};

// 결정 후 한 줄 요약
// 계획 승인의 결정 문구 (DM: "허용"이 아니라 진행 여부)
const PLAN_DECIDED: Readonly<Record<Exclude<ChatApproval["status"], "pending">, string>> = {
  allowed: "계획대로 진행",
  allowedSession: "진행 · 편집 자동 승인",
  denied: "계속 계획",
  cancelled: "중단됨",
};

const DECIDED: Readonly<Record<Exclude<ChatApproval["status"], "pending">, string>> = {
  allowed: "허용됨 · 이번만",
  allowedSession: "허용됨 · 이 대화에서 항상",
  denied: "거부됨",
  cancelled: "중단됨",
};

type DecidedStatus = Exclude<ChatApproval["status"], "pending">;

// 결정 줄 아이콘 (목업 06-04): 허용은 완료, 항상 허용은 권한 계열, 거부는 사용자 결정(실패 빨강 아님 — 도구 줄 "거부됨"과 같은 중립), 중단은 멈춤
const DECIDED_ICON: Readonly<Record<DecidedStatus, IconConcept>> = {
  allowed: "resultSuccess",
  allowedSession: "approved",
  denied: "resultFailed",
  cancelled: "stop",
};

// 허용만 색, 거부는 중립, 중단은 가장 조용히 (실패를 뜻하는 octagon-alert를 쓰던 것을 바꿈)
const DECIDED_TONE: Readonly<Record<DecidedStatus, string>> = {
  allowed: "text-success",
  allowedSession: "text-success",
  denied: "text-fg-secondary",
  cancelled: "text-fg-tertiary",
};

// 위험도 표시 (DS 10.4): 색과 두께가 한 방향으로만 올라감. 액센트는 주 버튼에만
const FRAME: Readonly<Record<ChatApproval["risk"], string>> = {
  R0: "border-separator-strong",
  R1: "border-separator-strong",
  R2: "border-warning",
  R3: "border-2 border-danger",
};

const ICON_TONE: Readonly<Record<ChatApproval["risk"], string>> = {
  R0: "text-fg-secondary",
  R1: "text-fg-secondary",
  R2: "text-warning",
  R3: "text-danger",
};

type ApprovalCardProps = {
  readonly approval: ChatApproval;
  readonly onDecide: (decision: ApprovalDecision) => void;
  // 보호 브랜치에서 새 브랜치 만들기 (M4-07)
  readonly branchActions?: BranchActions;
  // 가장 오래된 대기 카드만 키보드 포커스·단축키를 받음
  readonly active: boolean;
  // 여러 건이면 호출 순서 "1 / 2" (목업 06-06)
  readonly position?: string | null;
};

// 버튼 안 단축키 키캡 (DS 11.9): 실제로 그 버튼을 누르는 키만 표시
const KeyHint: React.FC<{ readonly keys: string }> = ({ keys }) => (
  <kbd aria-hidden className="text-caption-2 opacity-70">
    {keys}
  </kbd>
);

// 원문을 밑줄 칠 조각과 그대로 둘 조각으로
const splitByRanges = (
  text: string,
  ranges: readonly TextRange[],
): readonly { readonly text: string; readonly hit: boolean }[] => {
  const pieces = ranges.reduce<{ readonly cursor: number; readonly out: readonly { text: string; hit: boolean }[] }>(
    (acc, range) => ({
      cursor: range.end,
      out: [
        ...acc.out,
        { text: text.slice(acc.cursor, range.start), hit: false },
        { text: text.slice(range.start, range.end), hit: true },
      ],
    }),
    { cursor: 0, out: [] },
  );
  return [...pieces.out, { text: text.slice(pieces.cursor), hit: false }].filter((piece) => piece.text !== "");
};

/**
 * 위험 명령 미리보기 (목업 06-03 R3): 체인 안 어느 조각이 파괴적인지 물결 밑줄 + 무엇이 사라지는지
 * 위험도 자체는 호스트 값(R3)을 그대로 쓰고, 여기서는 어디가·무엇이를 보여주기만 함
 */
const DestructiveCommand: React.FC<{ readonly command: string }> = ({ command }) => {
  const { ranges, consequences } = useMemo(() => destructiveParts(command), [command]);
  return (
    <div className="flex flex-col gap-stack-xs">
      <pre
        data-component="DestructiveCommand"
        className="px-inset-card font-mono text-code break-all whitespace-pre-wrap text-fg"
      >
        <span className="text-fg-tertiary select-none">$ </span>
        {splitByRanges(command, ranges).map((piece, index) =>
          piece.hit ? (
            <mark
              key={index}
              className="bg-transparent text-danger underline decoration-danger decoration-wavy underline-offset-3"
            >
              {piece.text}
            </mark>
          ) : (
            <span key={index}>{piece.text}</span>
          ),
        )}
      </pre>
      <p
        data-component="DestructiveWarning"
        className="mx-inset-card flex gap-3 rounded-md bg-danger-subtle px-4 py-3 text-callout text-fg"
      >
        <Icon concept="warning" size={12} className="mt-1 shrink-0 text-danger" />
        <span>{[...consequences.map((sentence) => `${sentence}.`), "되돌릴 수 없습니다."].join(" ")}</span>
      </p>
    </div>
  );
};

/**
 * 권한 승인 카드 (M2-10, DS 11.9): [거부…] [이 대화에서 항상 허용] [이번만 허용 ⏎]
 * ⏎ 이번만 · ⌘⏎ 항상 · ⌘⌫ 거부. R3는 "항상 허용" 숨김, 기본 포커스는 거부
 */
export const ApprovalCard: React.FC<ApprovalCardProps> = ({
  approval,
  onDecide,
  active,
  branchActions,
  position = null,
}) => {
  // 편집·작성 대상 경로: 프로젝트 안이면 상대 경로(누르면 열림), 밖이면 절대 경로 그대로
  const actions = useTurnActions();
  const tool = approval.tool;
  const absolute = tool.kind === "edit" || tool.kind === "write" ? tool.path : null;
  const targetFile = absolute && actions ? projectPathOf(absolute, actions.root) : null;
  const targetPath = targetFile ?? absolute;
  const diff = useMemo(() => toolDiff(tool), [tool]);
  // MCP·기타 도구(계획 승인 제외)의 대상 줄·인자
  const otherSummary =
    tool.kind === "mcp" || (tool.kind === "other" && tool.name !== "ExitPlanMode")
      ? describeTool(tool, actions?.root)
      : null;
  const otherArgs =
    tool.kind === "mcp" || (tool.kind === "other" && tool.name !== "ExitPlanMode" && !TARGET_ONLY.has(tool.name))
      ? argsPreview(tool.input)
      : null;
  // 계획 승인(ExitPlanMode)은 "허용"이 아니라 진행 여부를 묻는 결정: CLI처럼 "계획대로 진행 / 계속 계획"으로
  const isPlan = tool.kind === "other" && tool.name === "ExitPlanMode";
  // 결정 후 줄의 대상: 대화의 도구 줄과 같은 말 ("편집 src/login.ts", "로그인 테스트 실행")
  const summary = describeTool(tool, actions?.root);
  const decidedSubject = isPlan ? null : summary.target ? `${summary.verb} ${summary.target}` : summary.verb;
  const label = isPlan
    ? {
        deny: "계속 계획…",
        always: "진행 · 편집 자동 승인",
        once: "계획대로 진행",
        reasonPlaceholder: "무엇을 바꿀까요? (선택, Claude에게 전달됩니다)",
      }
    : {
        deny: "거부…",
        always: "이 대화에서 항상 허용",
        once: "이번만 허용",
        reasonPlaceholder: "거부 사유 (선택, Claude에게 전달됩니다)",
      };
  // "항상 허용"의 범위: 규칙("Bash(npm test:*)")·권한 모드 전환. 위험(R3)이거나 범위가 없으면 버튼 없음
  const canAlways = approval.risk !== "R3" && approval.always.length > 0;
  const alwaysLabel = approval.always
    .map((scope) => (scope.kind === "rule" ? ruleLabel(scope.rule) : `권한 모드 ${PERMISSION_LABEL[scope.mode]}`))
    .join(", ");
  const [denying, setDenying] = useState(false);
  const [reason, setReason] = useState("");
  const allowRef = useRef<HTMLButtonElement>(null);
  const denyRef = useRef<HTMLButtonElement>(null);
  const reasonRef = useRef<HTMLInputElement>(null);
  const pending = approval.status === "pending";
  const destructive = approval.risk === "R3";
  // 한 키로 승인되면 안 됨 (위험 명령·CLI 안전 힌트): 기본 버튼은 거부
  const careful = destructive || approval.defaultToNo;
  // 보호 브랜치: 어디서 작업할지(새 브랜치·그대로)를 먼저 정해야 허용 버튼이 열림 (UX-AUDIT C1)
  const [branchChoice, setBranchChoice] = useState<"undecided" | "stay" | "moved">("undecided");
  const branchPending = approval.protectedBranch !== null && branchChoice === "undecided";
  const onProtected = approval.protectedBranch !== null && branchChoice === "stay";
  const branchRef = useRef<HTMLButtonElement>(null);
  const plan =
    approval.tool.kind === "other" && approval.tool.name === "ExitPlanMode"
      ? String(approval.tool.input["plan"] ?? "")
      : null;

  // 기본 버튼: R3·CLI 안전 힌트는 거부, 보호 브랜치 결정 전에는 [새 브랜치 만들기…] (⏎가 경고를 지나쳐 허용하지 않게)
  const defaultRef = careful ? denyRef : branchPending ? branchRef : allowRef;
  // 나타나면 기본 버튼에 포커스. 다른 곳에서 입력 중이면 가져가지 않음 (카드·헤더·알림으로 알림)
  // 브랜치를 정하면 기본 버튼이 바뀌어 열린 [이번만 허용]으로 (누른 경고 버튼이 사라져 포커스는 대화 쪽)
  useEffect(() => {
    active && pending && focusIsInChat() && defaultRef.current?.focus();
  }, [active, pending, defaultRef]);
  useEffect(() => {
    denying && reasonRef.current?.focus();
  }, [denying]);
  // ⌘⇧A: 다른 곳에서 작업하다 카드로 (스스로 옮긴 뒤의 ⏎는 의도한 결정)
  const scope = useChatScope();
  useEffect(
    () =>
      active && pending && hasAdeBridge()
        ? onChatEvent(scope, (event) => {
            event.type === "menu.command" && event.command === "chat.focusPending" && defaultRef.current?.focus();
          })
        : undefined,
    [active, pending, defaultRef, scope],
  );
  // 결정하면 버튼이 사라짐: 다음 카드가 받지 않으면 입력창으로 (포커스가 body로 사라지지 않게)
  useFocusFallbackOnEnd(pending, requestComposerFocus);

  const deny = (): void => onDecide({ behavior: "deny", message: reason.trim() || "사용자가 거부했습니다." });

  return pending ? (
    <section
      data-component="ApprovalCard"
      data-risk={approval.risk}
      // 지금 결정할 카드만 환기 (대기열 뒤 건은 펼쳐질 때 새로 시작)
      // 계획 승인은 위험이 아니라 Plan 모드의 다음 단계라 환기하지 않음 (목업 06-09 "Glow 없음")
      data-approval-glow={(active && !isPlan) || undefined}
      data-plan={isPlan || undefined}
      role="group"
      aria-label={`승인 필요: ${titleOf(approval.tool, approval.overwrite, approval.risk === "R3")}`}
      onKeyDown={(event) => {
        // 수식키까지 정확히: ⇧⌘⏎(대화 집중)가 "항상 허용"으로 처리되면 안 됨
        const always = isChord(event, "CmdOrCtrl+Enter") && canAlways && !careful && !branchPending;
        const reject = isChord(event, "CmdOrCtrl+Backspace");
        (always || reject) && event.preventDefault();
        always && onDecide({ behavior: "allow", scope: "session" });
        reject && setDenying(true);
      }}
      // 입력창 바로 위에 쌓이므로 입력창과 같은 반경 20 (안쪽 여백 12 → 버튼 8, 동심원)
      className={cn(
        "group flex flex-col gap-stack-xs rounded-composer border bg-surface-raised py-inset-card elevation-md",
        // 계획은 Plan 모드 색 --info (설정 바 Plan 캡슐과 같은 색 — 위험도 테두리와 구분, 목업 06-09)
        isPlan ? "border-info" : FRAME[approval.risk],
      )}
    >
      {approval.protectedBranch && (
        <ProtectedBranchNotice
          branch={approval.protectedBranch}
          suggestion={branchActions?.suggestion ?? "feat/work"}
          {...(branchActions ? { ops: branchActions.ops } : {})}
          primaryRef={branchRef}
          // 브랜치를 옮긴 뒤 승인은 대신 하지 않고 [이번만 허용]에 포커스 (목업 14-15)
          onReady={() => setBranchChoice("moved")}
          onProceed={() => setBranchChoice("stay")}
        />
      )}
      <div className="flex items-center gap-2 px-inset-card text-callout">
        <Icon
          concept={destructive ? "warning" : "approvalNeeded"}
          size={12}
          className={isPlan ? "text-info" : ICON_TONE[approval.risk]}
        />
        {/* R3는 머리글부터 위험한 명령임을 (목업 06-03 "위험한 명령 · 승인 필요") */}
        <span className={cn("font-semibold", destructive ? "text-danger" : "text-fg")}>
          {isPlan ? "계획 검토" : destructive ? "위험한 명령" : "승인 필요"}
        </span>
        <span className="min-w-0 flex-1 truncate text-fg">
          {titleOf(approval.tool, approval.overwrite, approval.risk === "R3")}
        </span>
        {/* 포커스가 카드 밖에 있을 때만: 키보드로 오는 길 */}
        {active && <PendingHint />}
        {position && (
          <span data-component="ApprovalPosition" className="shrink-0 text-caption text-fg-tertiary tabular-nums">
            {position}
          </span>
        )}
      </div>
      {/* 바꿀 파일 (DS 11.9 "✎ Edit src/…"): 편집·작성 승인에서 어떤 파일인지가 판단의 핵심인데 diff만 있었음 */}
      {targetPath && (
        // 파일 경로 + 바뀐 줄 수 (diff 아래 홀로 있던 "+1"을 경로 옆으로)
        <div className="flex min-w-0 items-center gap-2 px-inset-card">
          <p data-component="ApprovalTarget" className="flex min-w-0 flex-1 items-center gap-2 text-callout">
            <Icon
              concept={approval.tool.kind === "write" ? "toolWrite" : "toolEdit"}
              size={12}
              className="shrink-0 text-fg-secondary"
            />
            {targetFile && actions?.openAt ? (
              <button
                type="button"
                title="편집기에서 열기"
                onClick={() => actions.openAt?.(targetFile, null)}
                className="flex min-w-0 cursor-pointer hover:underline"
              >
                <PathText path={targetPath} className="font-mono text-code text-fg" />
              </button>
            ) : (
              <PathText path={targetPath} className="font-mono text-code text-fg" />
            )}
          </p>
          {diff && <DiffStat lines={diff} removedUnknown={approval.overwrite === true} />}
        </div>
      )}
      {/* MCP·기타 도구: 무엇을(서버·도구·주소) 어떤 인자로 — 제목만으로는 판단할 수 없었음 */}
      {otherSummary && (
        <p
          data-component="ApprovalTarget"
          className="flex min-w-0 items-center gap-2 px-inset-card text-callout text-fg"
        >
          <Icon concept={otherSummary.icon} size={12} className="shrink-0 text-fg-secondary" />
          <span className="shrink-0">{otherSummary.verb}</span>
          {otherSummary.target && <span className="min-w-0 truncate font-mono text-code">{otherSummary.target}</span>}
        </p>
      )}
      {/* 명령의 목적 (Claude가 붙인 설명): 명령만으로는 왜 실행하는지 알기 어려움 — 대화의 도구 줄에는 있었는데 결정하는 카드에는 없었음 */}
      {approval.tool.kind === "bash" && approval.tool.description && (
        <p
          data-component="ApprovalPurpose"
          className="flex min-w-0 items-center gap-2 px-inset-card text-callout text-fg"
        >
          <Icon concept="terminalCommand" size={12} className="shrink-0 text-fg-secondary" />
          <span className="min-w-0 truncate">{approval.tool.description}</span>
        </p>
      )}
      {/* SDK가 만든 원문 문구 (M0-S5): 앱 문구가 다 설명하지 못하는 도구(MCP·모르는 도구)에만 보조 설명으로 */}
      {/* 편집·작성·명령·계획 등은 머리글·대상·미리보기가 같은 말을 해서 영어 원문·내부 도구 이름의 반복이 됨 */}
      {approval.title && !ownWording(approval.tool) && (
        <p data-component="ApprovalSdkTitle" className="px-inset-card text-caption text-fg-secondary">
          {approval.title}
        </p>
      )}
      {/* 인자는 SDK 문구 뒤, 미리보기 자리에 (머리글 → 대상 → 문구 → 내용 순서) */}
      {otherArgs && (
        <pre
          data-component="ApprovalArgs"
          className="overflow-x-auto px-inset-card font-mono text-code whitespace-pre text-fg-secondary"
        >
          {otherArgs}
        </pre>
      )}
      {plan !== null ? (
        <div className="max-h-(--composer-max-h) overflow-y-auto px-inset-card">
          <Markdown text={plan} />
        </div>
      ) : destructive && approval.tool.kind === "bash" ? (
        <DestructiveCommand command={approval.tool.command} />
      ) : (
        <ToolPreview
          entry={{
            toolUseId: (approval.toolUseId ?? approval.requestId) as ToolUseId,
            tool: approval.tool,
            parentToolUseId: null,
            risk: approval.risk,
            result: null,
          }}
        />
      )}
      {/* 미리보기는 새 내용(+N −0)만 보여서 지금 내용이 사라진다는 사실이 안 보임 */}
      {approval.overwrite && (
        <p data-component="OverwriteNote" className="px-inset-card text-caption text-warning">
          지금 파일 내용 전체를 위 내용으로 바꿉니다.
        </p>
      )}
      {approval.reason && <p className="px-inset-card text-caption text-fg-secondary">{approval.reason}</p>}
      {denying ? (
        <div className="flex items-center gap-2 px-inset-card">
          <input
            ref={reasonRef}
            aria-label="거부 사유"
            value={reason}
            placeholder={label.reasonPlaceholder}
            onChange={(event) => setReason(event.target.value)}
            onKeyDown={(event) => {
              // 입력 중엔 카드 단축키를 받지 않음: ⌘⏎가 카드의 "항상 허용"으로, ⌘⌫가 "거부…"로 번지면
              // 거부와 허용이 함께 처리되고 ⌘⌫(줄 앞까지 지우기)도 막혔음
              event.stopPropagation();
              const send =
                (isChord(event, "Enter") || isChord(event, "CmdOrCtrl+Enter")) && !event.nativeEvent.isComposing;
              const cancel = event.key === "Escape";
              (send || cancel) && event.preventDefault();
              send && deny();
              cancel && setDenying(false);
            }}
            className="h-control-md flex-1 rounded-md border border-separator-strong bg-surface px-4 text-body text-fg outline-none focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-solid"
          />
          <Button variant="destructive" onClick={deny}>
            거부
          </Button>
        </div>
      ) : (
        // 좁으면 줄바꿈: 순서 그대로, 기본 버튼은 마지막 줄 오른쪽 (justify-end)
        <div className="flex flex-wrap items-center justify-end gap-2 px-inset-card">
          {/* 배경 없는 버튼: 글자를 카드 정렬선에 맞춤 (hover 배경만 바깥으로) */}
          <Button
            ref={denyRef}
            // 계속 계획은 파괴적이지 않음: 빨간색은 거부에만
            variant={isPlan ? "plain" : "destructivePlain"}
            className="-ml-4"
            data-default-action={careful || undefined}
            onClick={() => setDenying(true)}
          >
            {label.deny}
            {/* R3·안전 힌트는 거부에 기본 포커스라 ⏎가 거부를 누름 */}
            <KeyHint keys={careful ? "⏎" : "⌘⌫"} />
          </Button>
          <span className="flex-1" />
          {/* 무엇을 묻지 않게 되는지 결정 전에 (CLI "don't ask again for npm test commands") — 범위가 없으면 이번만과 같아 숨김 */}
          {canAlways && (
            <Tooltip label={`이 대화에서 묻지 않음: ${alwaysLabel}`}>
              <Button
                variant="secondary"
                aria-description={`이 대화에서 묻지 않음: ${alwaysLabel}`}
                disabled={branchPending}
                onClick={() => onDecide({ behavior: "allow", scope: "session" })}
              >
                {label.always}
                {!careful && <KeyHint keys="⌘⏎" />}
              </Button>
            </Tooltip>
          )}
          <Button
            ref={allowRef}
            data-default-action={(!careful && !branchPending) || undefined}
            variant="primary"
            disabled={branchPending}
            onClick={() => onDecide({ behavior: "allow", scope: "once" })}
          >
            {/* 그대로 진행하기로 했으면 어느 브랜치를 고치는지 버튼에도 */}
            {onProtected ? `${approval.protectedBranch}에 ${label.once}` : label.once}
            {/* 브랜치 결정 전에는 ⏎가 이 버튼을 누르지 않음 */}
            {!careful && !branchPending && <KeyHint keys="⏎" />}
          </Button>
        </div>
      )}
    </section>
  ) : (
    <div
      data-component="ApprovalCard"
      data-status={approval.status}
      className={cn(
        "flex flex-col gap-px px-1 text-caption",
        approval.status === "cancelled" ? "text-fg-tertiary" : "text-fg-secondary",
      )}
    >
      <p className="flex items-center gap-2">
        <Icon
          concept={DECIDED_ICON[approval.status]}
          size={12}
          className={cn("shrink-0", DECIDED_TONE[approval.status])}
        />
        {/* 무엇을 결정했는지 (여러 건이면 "허용됨 · 이번만"만으로는 어느 도구인지 모름). 계획은 대상이 없음 */}
        {decidedSubject && <span className="min-w-0 truncate">{decidedSubject}</span>}
        <span className="shrink-0">
          {/* 앞 공백: 화면은 flex 간격, 읽기 프로그램·텍스트에는 낱말 구분 */}
          {decidedSubject && " · "}
          {(isPlan ? PLAN_DECIDED : DECIDED)[approval.status]}
        </span>
        {/* 이 대화에서 묻지 않게 된 범위 (목업 06-04 "Bash(npm install:*)") — 무엇을 넓게 허용했는지 남김, 해제는 권한 모드 메뉴 */}
        {approval.status === "allowedSession" && !isPlan && alwaysLabel && (
          <span data-component="ApprovedScope" className="min-w-0 truncate font-mono text-fg-tertiary">
            {alwaysLabel}
          </span>
        )}
      </p>
      {/* 사유는 다음 줄에 전부 (한 줄 끝에서 잘리면 Claude에게 뭐라고 했는지 다시 볼 수 없었음) — 도구 카드와 같은 "사유:" */}
      {approval.denyReason && approval.denyReason !== "사용자가 거부했습니다." && (
        <p data-component="DenyReason" className="pl-6 wrap-break-word">
          사유: {approval.denyReason}
        </p>
      )}
    </div>
  );
};

/**
 * 승인 도크 (DS 11.9): 대기 중인 승인은 입력창 위에 고정해 스크롤과 상관없이 한 번에 닿게 (DS 원칙 91행)
 */
export const ApprovalDock: React.FC<{
  readonly approvals: readonly ChatApproval[];
  readonly onDecide: (approval: ChatApproval, decision: ApprovalDecision) => void;
  readonly branchActions?: BranchActions;
}> = ({ approvals, onDecide, branchActions }) =>
  approvals.length > 0 ? (
    <div data-component="ApprovalDock" aria-live="assertive" className="flex flex-col gap-stack-xs">
      {approvalQueue(approvals).map(({ approval, role, position }) =>
        role === "queued" ? (
          <QueuedApproval key={approval.requestId} approval={approval} position={position} />
        ) : (
          <ApprovalCard
            key={approval.requestId}
            approval={approval}
            active={role === "active"}
            position={position}
            onDecide={(decision) => onDecide(approval, decision)}
            {...(branchActions ? { branchActions } : {})}
          />
        ),
      )}
    </div>
  ) : null;

/**
 * 순서를 기다리는 승인 (목업 06-06): 도구 + 대상 한 줄, 버튼 없음 — 앞 카드를 결정하면 펼쳐짐
 * 두 카드를 함께 펼치면 어느 쪽 버튼·단축키인지 헷갈리고 도크가 대화를 덮음
 */
const QueuedApproval: React.FC<{ readonly approval: ChatApproval; readonly position: string | null }> = ({
  approval,
  position,
}) => {
  const described = describeTool(approval.tool, useTurnActions()?.root);
  // 명령은 설명 대신 명령 자체 (목업 06-06): 무엇을 승인하게 될지는 명령이 정함
  const summary =
    approval.tool.kind === "bash" ? { ...described, verb: "명령 실행", target: approval.tool.command } : described;
  return (
    <p
      data-component="QueuedApproval"
      className="flex h-control-md min-w-0 items-center gap-2 rounded-composer border border-separator bg-surface-raised px-inset-card text-callout text-fg opacity-60"
    >
      <span className="shrink-0 font-semibold">다음 승인</span>
      <Icon concept={summary.icon} size={12} className="shrink-0 text-fg-secondary" />
      <span className="shrink-0">{summary.verb}</span>
      {summary.target && <span className="min-w-0 flex-1 truncate font-mono text-code">{summary.target}</span>}
      {position && <span className="ml-auto shrink-0 text-caption text-fg-tertiary tabular-nums">{position}</span>}
    </p>
  );
};

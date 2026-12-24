import { Fragment, memo, useEffect, useMemo, useState } from "react";
import {
  type ChatItem,
  type ChatTool,
  type ChatTurn,
  type InterruptTrigger,
  useChatStore,
} from "../../stores/chat.mts";
import { formatTokens } from "#shared/domain/usage.mts";
import { AutoRequestBlock } from "./AutoRequestBlock.tsx";
import { type AutoRequestView, autoRequestOf } from "./auto-request.mts";
import { TurnFailureNotice } from "./TurnFailureNotice.tsx";
import { TurnChangeSummary } from "./TurnChangeSummary.tsx";
import { useRewindStore } from "../../stores/rewind.mts";
import { Button } from "../../components/ui/Button.tsx";
import { Icon } from "../../theme/icons.tsx";
import { Markdown } from "./Markdown.tsx";
import { ThinkingBlock } from "./ThinkingBlock.tsx";
import { ToolCard } from "./ToolCard.tsx";
import { ToolLine } from "./ToolLine.tsx";
import { QuestionExchange, questionsOf } from "./QuestionExchange.tsx";
import {
  type RenderItem,
  isQuestionEntry,
  type SubagentRun,
  renderItems,
  splitOpening,
  subagentChildrenView,
  subagentRunsOf,
  toLanes,
} from "./tool-groups.mts";
import { CompactLane } from "./CompactLane.tsx";
import { ToolImages } from "./ToolImages.tsx";
import { OtherChangesNote } from "./OtherChangesNote.tsx";
import { useViewPrefs } from "../../stores/view-prefs.mts";
import { useTurnActions } from "./turn-actions.mts";
import { turnMetaParts } from "./turn-meta.mts";
import { useBillingStore } from "../../stores/billing.mts";
import { cn } from "../../lib/cn.mts";
import type { SentAttachment } from "#shared/domain/attachment.mts";
import { AttachmentTray } from "../composer/AttachmentTray.tsx";
import { copyText } from "../../lib/clipboard.mts";
import { turnText } from "./turn-text.mts";
import { Spinner } from "../../components/ui/Spinner.tsx";

// 서브에이전트 안의 도구 (목업 SubagentChildren): 들여쓰기 + 왼쪽 선, 최근 5개만
const CHILD_LIMIT = 5;
// 턴의 도구 목록이 바뀔 때만 다시 그림 (본문이 스트리밍되는 동안은 그대로)
const SubagentChildren = memo<{ readonly tools: ChatTurn["tools"]; readonly parentId: string }>(
  ({ tools, parentId }) => {
    // 펼침은 사용자가 고른 그대로 유지 (실행 중 펼쳤으면 끝나도 접지 않음)
    const [expanded, setExpanded] = useState(false);
    const children = Object.values(tools).filter((tool) => tool.parentToolUseId === parentId);
    const parent = tools[parentId];
    // 끝난 서브에이전트 (목업 05-06): 자식 목록은 접고 머리 줄의 "도구 N회 · 경과"로 — 병렬로 여럿이면 대화가 자식 줄로 길어짐
    const done = parent !== undefined && (parent.result !== null || parent.declined !== undefined);
    const { shown, hidden } = subagentChildrenView(children, expanded, done, CHILD_LIMIT);
    return children.length > 0 ? (
      <div
        data-component="SubagentChildren"
        className="ml-inset-card flex flex-col border-l border-separator pl-inset-card"
      >
        {hidden > 0 && (
          <button
            type="button"
            aria-expanded={false}
            onClick={() => setExpanded(true)}
            className="flex min-h-control-sm items-center gap-1 self-start rounded-md text-caption text-fg-tertiary hover:text-fg"
          >
            <Icon concept="expand" size={12} />
            {done ? `도구 ${children.length}개 보기` : `이전 도구 ${hidden}개`}
          </button>
        )}
        {shown.map((child) => (
          <ToolLine key={child.toolUseId} entry={child} />
        ))}
        {expanded && (
          <button
            type="button"
            aria-expanded
            onClick={() => setExpanded(false)}
            className="flex min-h-control-sm items-center gap-1 self-start rounded-md text-caption text-fg-tertiary hover:text-fg"
          >
            <Icon concept="expand" size={12} className="-rotate-90" />
            접기
          </button>
        )}
      </div>
    ) : null;
  },
);
SubagentChildren.displayName = "SubagentChildren";

// 연속 조회 도구 묶음 한 줄 (P3)
const ReadGroup: React.FC<{ readonly count: number; readonly done: boolean }> = ({ count, done }) => (
  <div data-component="ToolLine" className="flex min-h-control-sm items-center gap-2 text-callout text-fg-secondary">
    <span>파일 {count}개 조회</span>
    {!done && <Spinner />}
  </div>
);

// 말풍선 첫 줄 가운데에 맞춤: 위 여백 8 + 행간 22의 절반 = 19 = 8 + 버튼 22의 절반
const HOVER_BUTTON =
  "relative mt-4 flex size-control-sm items-center justify-center rounded-md text-fg-tertiary hit-area opacity-0 group-hover:opacity-100 hover:bg-hover hover:text-fg focus-visible:opacity-100";

// 턴 메타 줄 (목업 05-12): 걸린 시간 · 입력/출력 토큰 + 응답 복사 — 턴에 마우스를 올리거나 키보드로 오면 보임 (일상은 조용하게, P3)
// 자리는 늘 잡아 둬 보일 때 레이아웃이 흔들리지 않음. 변경 요약 카드가 있으면 그 아래 (요약 → 메타 순서)
// 응답 복사: 본문 마크다운 그대로 — PR 설명·커밋 메시지·문서에 옮겨 쓰기 (Claude Desktop·ChatGPT 관례)
const TurnMeta: React.FC<{ readonly parts: readonly string[]; readonly text: string }> = ({ parts, text }) => {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const timer = copied ? setTimeout(() => setCopied(false), COPIED_MS) : undefined;
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <div
      data-component="TurnMeta"
      className="flex h-control-sm items-center gap-2 text-caption text-fg-tertiary numeric opacity-0 transition-opacity duration-(--duration-fast) group-hover/turn:opacity-100 focus-within:opacity-100"
    >
      {parts.length > 0 && <Icon concept="duration" size={12} className="shrink-0" />}
      <span className="min-w-0 truncate">{parts.join(" · ")}</span>
      <span className="flex-1" />
      {text !== "" && (
        <button
          type="button"
          data-component="TurnCopy"
          aria-label="응답 복사"
          onClick={() => void copyText(text).then(setCopied)}
          className="hit-area relative flex h-control-sm shrink-0 items-center gap-1 rounded-md px-1 text-caption text-fg-tertiary hover:bg-hover hover:text-fg"
        >
          <Icon concept={copied ? "checked" : "copy"} size={12} className={cn(copied && "text-success")} />
          {copied ? "복사됨" : "복사"}
        </button>
      )}
    </div>
  );
};

// "복사됨" 표시 시간 (ms)
const COPIED_MS = 1500;

// 보낸 메시지 수정 (DS 11.21): ⏎ 다시 보내기 · ⇧⏎ 줄바꿈 · Esc 취소
// 수정 시 첨부 안내: 첨부는 그대로 다시 보내고 이미지는 원본이 없어 빠짐 (첨부 편집은 하지 않음)
const resendNote = (attachments: readonly SentAttachment[]): string => {
  const images = attachments.filter((attachment) => attachment.kind === "image").length;
  const kept = attachments.length - images;
  return [
    "이후 대화는 지워집니다. 파일은 그대로 둡니다.",
    ...(kept > 0 ? [`첨부 ${kept}개는 그대로 보냅니다.`] : []),
    ...(images > 0 ? [`이미지 ${images}개는 다시 보내지 않습니다.`] : []),
  ].join(" ");
};

const MessageEditor: React.FC<{
  readonly initial: string;
  readonly attachments: readonly SentAttachment[];
  readonly onSubmit: (text: string) => Promise<boolean>;
  readonly onCancel: () => void;
}> = ({ initial, attachments, onSubmit, onCancel }) => {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const sendable = text.trim() !== "" && !busy;
  // 성공하면 이 턴이 화면에서 사라지므로 실패했을 때만 상태를 되돌림
  const submit = async (): Promise<void> => {
    setBusy(true);
    (await onSubmit(text)) || setBusy(false);
  };
  return (
    <div
      data-component="MessageEditor"
      className="flex w-full max-w-(--user-bubble-max) flex-col gap-1 rounded-lg border border-separator-strong bg-surface-raised p-2"
    >
      <textarea
        aria-label="수정할 메시지 입력"
        autoFocus
        rows={1}
        value={text}
        disabled={busy}
        onChange={(event) => setText(event.target.value)}
        // 커서를 끝으로
        onFocus={(event) => event.currentTarget.setSelectionRange(text.length, text.length)}
        onKeyDown={(event) => {
          const send = event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing;
          const cancel = event.key === "Escape";
          (send || cancel) && event.preventDefault();
          // 같은 Esc가 입력창의 중단·되감기로 이어지지 않게
          cancel && event.stopPropagation();
          send && sendable && void submit();
          cancel && onCancel();
        }}
        className="field-sizing-content max-h-(--composer-max-h) w-full resize-none overflow-y-auto bg-transparent px-1 text-body text-fg outline-none"
      />
      <div className="flex items-center gap-2">
        <span className="flex-1 text-caption text-fg-tertiary">{resendNote(attachments)}</span>
        <Button size="sm" onClick={onCancel} disabled={busy}>
          취소
        </Button>
        <Button size="sm" variant="primary" loading={busy} disabled={!sendable} onClick={() => void submit()}>
          다시 보내기
        </Button>
      </div>
    </div>
  );
};

// 말풍선 한 줄 (첨부만 보냈으면 버튼만 남기고 말풍선은 숨김)
const MessageBubble: React.FC<{
  readonly text: string;
  // 앱이 대신 쓴 요청 (Git 패널 PR 요청·작업 틀 요청): 말풍선 대신 요약 블록
  readonly request: AutoRequestView | null;
  readonly onRewind?: (() => void) | undefined;
  readonly onEdit?: (() => void) | undefined;
  readonly onFork?: (() => void) | undefined;
}> = ({ text, request, onRewind, onEdit, onFork }) => (
  <div data-component="MessageRow" className="group flex w-full items-start justify-end gap-1">
    {onFork && (
      <button type="button" aria-label="새 작업 공간으로 분기" onClick={onFork} className={HOVER_BUTTON}>
        <Icon concept="fork" size={12} />
      </button>
    )}
    {onEdit && (
      <button type="button" aria-label="메시지 수정" onClick={onEdit} className={HOVER_BUTTON}>
        <Icon concept="rename" size={12} />
      </button>
    )}
    {onRewind && (
      <button type="button" aria-label="여기로 되감기" onClick={onRewind} className={HOVER_BUTTON}>
        <Icon concept="rewind" size={12} />
      </button>
    )}
    {/* 공백 없는 긴 문자열(URL·경로)도 말풍선 안에서 줄바꿈: flex 항목 최소 너비가 문자열 길이로 늘어 대화가 가로로 넘치지 않게 */}
    {request ? (
      <AutoRequestBlock view={request} text={text} />
    ) : (
      text !== "" && (
        // 대화 본문과 같은 읽기 크기, 한 줄 38px: Regular 컨트롤(28)과 구분되어 버튼처럼 보이지 않게 (디자인 개선 P0-3)
        <p className="max-w-(--user-bubble-max) min-w-(--user-bubble-min) rounded-lg bg-surface-sunken px-inset-card py-4 text-chat wrap-anywhere whitespace-pre-wrap text-fg">
          {text}
        </p>
      )
    )}
  </div>
);

// 사용자 메시지 (오른쪽 정렬 말풍선). 되감기 지점이면 hover 시 왼쪽에 수정·flag 버튼 (DS 11.21)
// 첨부는 말풍선 위에 입력창과 같은 타일·카드로 (읽기 전용, 누르면 미리보기)
export const UserMessage: React.FC<{
  readonly text: string;
  readonly attachments: readonly SentAttachment[];
  readonly onRewind?: (() => void) | undefined;
  readonly onEdit?: ((text: string) => Promise<boolean>) | undefined;
  readonly onFork?: (() => void) | undefined;
}> = ({ text, attachments, onRewind, onEdit, onFork }) => {
  const [editing, setEditing] = useState(false);
  const request = autoRequestOf(text);
  return editing && onEdit ? (
    <div data-component="MessageRow" data-prompt-anchor className="flex justify-end">
      <MessageEditor initial={text} attachments={attachments} onSubmit={onEdit} onCancel={() => setEditing(false)} />
    </div>
  ) : (
    // data-prompt-anchor: 고정 헤더가 말풍선이 보이는지 판단하는 기준
    <div data-component="UserMessage" data-prompt-anchor className="flex flex-col items-end gap-stack-xs">
      {attachments.length > 0 && (
        <div data-component="SentAttachments" className="w-full max-w-(--user-bubble-max)">
          <AttachmentTray mode="sent" attachments={attachments} />
        </div>
      )}
      {/* 자동 생성 요청은 고쳐 쓸 글이 아님 (시트에서 다시 요청) — 되감기만 */}
      <MessageBubble
        text={text}
        request={request}
        onRewind={onRewind}
        onEdit={onEdit && !request ? () => setEditing(true) : undefined}
        onFork={onFork}
      />
    </div>
  );
};

// 중단 구분선 (목업 InterruptDivider): 부분 응답은 그대로 두고 캐럿만 제거
// 중단 구분선 (목업 05-09): 무엇으로 멈췄는지. 앱 밖 사유(연결 끊김 등)면 "중단됨"
const INTERRUPT_LABEL: Readonly<Record<InterruptTrigger, string>> = {
  shortcut: "⌘.",
  button: "중단 버튼",
};

const InterruptDivider: React.FC<{ readonly by: InterruptTrigger | undefined }> = ({ by }) => (
  <div data-component="InterruptDivider" className="flex items-center gap-2 text-caption text-fg-tertiary">
    <span className="h-px flex-1 bg-separator" />
    {by ? `사용자가 중단함 · ${INTERRUPT_LABEL[by]}` : "중단됨"}
    <span className="h-px flex-1 bg-separator" />
  </div>
);

// Claude 프로세스가 죽어 멈춘 턴 (목업 05 "안내 / 프로세스 종료"): 사용자가 중단한 "중단됨"과 구분 — 이유와 이어 가는 법
// 같은 대화로 이어지는 것은 컨트롤러가 다음 보내기를 그 세션 이어가기로 바꾸기 때문 (afterHostCrash)
const HostCrashNotice: React.FC = () => (
  <div
    data-component="HostCrashNotice"
    role="alert"
    className="flex items-start gap-2 rounded-lg bg-danger-subtle px-inset-card py-2 text-callout text-fg"
  >
    <Icon concept="blocked" size={16} className="mt-px shrink-0 text-danger" />
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <p className="font-semibold">Claude 프로세스가 종료되어 이 응답이 멈췄습니다</p>
      <p className="text-fg-secondary">대화 기록은 저장되어 있습니다. 다음 메시지를 보내면 같은 대화로 이어집니다.</p>
    </div>
  </div>
);

// 대화 압축 구분선 (CLI "Conversation compacted"): 이 위의 대화는 Claude에게 요약으로만 남음을 알림
const CompactMark: React.FC<{ readonly item: Extract<ChatItem, { kind: "compact" }> }> = ({ item }) => (
  <div
    data-component="CompactMark"
    role="note"
    className="flex items-center gap-2 text-caption text-fg-tertiary"
    title="이 위의 대화는 Claude에게 요약으로만 남습니다. 앞의 세부 내용이 필요하면 다시 알려 주세요."
  >
    <span className="h-px flex-1 bg-separator" />
    {item.preTokens === null
      ? "앞 대화를 요약함"
      : `${item.trigger === "auto" ? "컨텍스트가 차서 앞 대화를 요약함" : "앞 대화를 요약함"} · ${formatTokens(item.preTokens)}${
          item.postTokens !== null ? ` → ${formatTokens(item.postTokens)}` : ""
        } 토큰`}
    <span className="h-px flex-1 bg-separator" />
  </div>
);

// 병렬 서브에이전트 묶음 줄 (목업 14-16): 같은 자리에서 함께 시작한 서브에이전트가 몇 개이고 몇 개 끝났는지
const SubagentGroupLine: React.FC<{ readonly run: SubagentRun }> = ({ run }) => (
  <p data-component="SubagentGroup" className="flex items-center gap-2 text-caption text-fg-secondary">
    <Icon concept="subagent" size={12} className="shrink-0" />
    서브에이전트 {run.total}개 병렬 실행
    <span className="text-fg-tertiary numeric">· {run.done}개 완료</span>
  </p>
);

// 활동 레인: 도구 줄·카드 묶음 (카드 사이 8px, 본문과는 글자 크기·표면으로 구분). 이웃한 서브에이전트 묶음은 위에 한 줄
const ActivityLane: React.FC<{
  readonly entries: readonly RenderItem[];
  readonly tools: ChatTurn["tools"];
  readonly renderEntry: (entry: RenderItem) => React.ReactNode;
}> = ({ entries, tools, renderEntry }) => {
  const runs = subagentRunsOf(entries, tools);
  return (
    <div data-component="ActivityLane" className="flex flex-col gap-stack-sm">
      {entries.map((entry, index) => {
        const run = runs.get(index);
        return run ? (
          <Fragment key={`run-${keyOf(entry)}`}>
            <SubagentGroupLine run={run} />
            {renderEntry(entry)}
          </Fragment>
        ) : (
          renderEntry(entry)
        );
      })}
    </div>
  );
};

// 레인 key: 첫 항목 id
const keyOf = (entry: RenderItem | undefined): string =>
  entry?.kind === "reads" ? (entry.ids[0] ?? "reads") : (entry?.item.id ?? "lane");

// 백그라운드로 옮길 수 있는 도구: 결과를 기다리는 메인 대화의 포그라운드 Bash·서브에이전트
const backgroundable = (tool: ChatTool): boolean =>
  tool.result === null &&
  tool.parentToolUseId === null &&
  ((tool.tool.kind === "bash" && !tool.tool.background) || tool.tool.kind === "task");

// 턴 마커 (UX 1): 긴 대화에서 Claude 응답이 시작되는 지점
const TurnMarker: React.FC = () => (
  <div data-component="TurnMarker" className="flex items-center gap-2 text-caption text-fg-tertiary">
    <span aria-hidden className="size-3 rounded-full bg-accent" />
    Claude
  </div>
);

/**
 * 한 턴 (목업 AssistantTurn): 사용자 메시지 → 블록·도구가 도착한 순서대로
 * 끝난 턴은 참조가 같아 다시 그리지 않음 (M2-07)
 */
// restored: 불러온 지난 대화의 턴 (목업 10-07b: 도구 카드는 요약 한 줄로 접고 글 응답만 펼쳐 둠 — 지난 맥락은 글로 훑음)
export const AssistantTurn = memo<{
  readonly turn: ChatTurn;
  readonly streaming: boolean;
  readonly restored?: boolean;
}>(({ turn, streaming, restored = false }) => {
  // 캐럿·펄스는 마지막 항목이 텍스트·thinking일 때만 (도구 실행 중이면 도구 줄이 진행 표시)
  const lastItem = turn.items.at(-1)?.id;
  const actions = useTurnActions();
  const rewindApi = useRewindStore.useApi();
  const messageId = turn.userMessageId;
  // 승인 대기 중인 도구: 본문 카드는 접고 결정은 입력창 위 승인 카드에서 (같은 diff 두 번 방지). 문자열로 골라 참조 비교
  const pendingIds = useChatStore((state) =>
    state.approvals
      .filter((approval) => approval.status === "pending" && approval.toolUseId !== null)
      .map((approval) => approval.toolUseId)
      .join("\n"),
  ).split("\n");
  // 항목·도구가 바뀔 때만 다시 묶음 (본문 조각이 이어 붙는 동안은 둘 다 참조가 같음)
  const items = turn.items;
  const tools = turn.tools;
  const entries = useMemo(() => renderItems({ items, tools }), [items, tools]);
  const blocks = turn.blocks;
  // 간결히 보기 (백로그 6): 활동 레인을 요약 한 줄로 — 불러온 지난 턴은 늘 (누르면 그 레인만 펼침)
  const compact = useViewPrefs((state) => state.chatCompact) || restored;
  // 간결히 보기에선 도구 사이 thinking도 같은 레인으로 (요약 한 줄이 여러 줄로 쪼개지지 않게)
  // 평소엔 블록 종류를 보지 않으므로 본문 조각마다 다시 묶지 않음
  const kinds = compact ? blocks : null;
  const lanes = useMemo(
    () =>
      toLanes(
        entries,
        kinds
          ? (entry) => entry.kind === "item" && entry.item.kind === "block" && kinds[entry.item.id]?.kind === "thinking"
          : undefined,
        (entry) => isQuestionEntry(entry, tools),
      ),
    [entries, kinds, tools],
  );
  // 함께 시작한 메시지 말풍선은 첫 메시지 바로 아래, Claude 응답 표시 위에
  const { opening, answer } = splitOpening(lanes);
  // 끝난 턴만 복사 대상 (스트리밍 중에는 아직 바뀜)
  const copyable = useMemo(() => (turn.end ? turnText({ items, blocks }) : ""), [turn.end, items, blocks]);
  const showCost = useBillingStore((state) => state.mode === "api");
  const metaParts = useMemo(() => (turn.end ? turnMetaParts(turn.end, showCost) : []), [turn.end, showCost]);
  const renderEntry = (entry: RenderItem): React.ReactNode => {
    if (entry.kind === "reads") {
      // 끝남: 결과가 왔거나 중단으로 끝남 ("중단됨" — 돌던 표시가 남지 않게)
      const done = entry.ids.every((id) => turn.tools[id]?.result || turn.tools[id]?.declined);
      const reads = entry.ids.flatMap((id) => (turn.tools[id] ? [turn.tools[id]] : []));
      return (
        <Fragment key={entry.ids[0]}>
          <ReadGroup count={entry.ids.length} done={done} />
          <ToolImages tools={reads} />
        </Fragment>
      );
    }
    const item = entry.item;
    const block = item.kind === "block" ? turn.blocks[item.id] : undefined;
    const tool = item.kind === "tool" ? turn.tools[item.id] : undefined;
    const questions = tool ? questionsOf(tool) : [];
    return item.kind === "compact" ? (
      <CompactMark key={item.id} item={item} />
    ) : item.kind === "message" ? (
      <UserMessage key={item.id} text={item.text} attachments={item.attachments} />
    ) : block?.kind === "thinking" ? (
      <ThinkingBlock
        key={item.id}
        text={block.text}
        streaming={streaming && item.id === lastItem}
        tokens={block.tokens ?? 0}
        startedAt={block.startedAt}
        updatedAt={block.updatedAt}
      />
    ) : block ? (
      <div key={item.id} className="relative">
        <Markdown text={block.text} />
        {streaming && item.id === lastItem && (
          <span
            aria-hidden
            className="inline-block h-(--caret-h) w-(--caret-w) animate-pulse bg-accent align-text-bottom"
          />
        )}
      </div>
    ) : tool && questions.length > 0 ? (
      <QuestionExchange key={item.id} entry={tool} questions={questions} />
    ) : tool ? (
      // 스크린샷·이미지 Read 결과는 카드 아래 축소본 (누르면 원본)
      <Fragment key={item.id}>
        <ToolCard
          entry={tool}
          pendingApproval={pendingIds.includes(tool.toolUseId)}
          // 간결히 보기에선 도구가 펼친 레인 안에만 그려짐: 제목만, 누르면 본문
          collapsible={compact}
          onBackground={
            streaming && actions?.sendToBackground && backgroundable(tool)
              ? () => actions.sendToBackground?.(tool.toolUseId)
              : undefined
          }
        >
          {tool.tool.kind === "task" && <SubagentChildren tools={turn.tools} parentId={tool.toolUseId} />}
        </ToolCard>
        {tool.result?.images && <ToolImages tools={[tool]} />}
      </Fragment>
    ) : null;
  };
  return (
    <article
      data-component="AssistantTurn"
      aria-label="대화 턴"
      className="group/turn flex flex-col gap-stack-md py-stack-md"
    >
      {turn.userText !== null && (
        <UserMessage
          text={turn.userText}
          attachments={turn.userAttachments}
          onRewind={messageId && turn.end ? () => rewindApi.getState().open(turn.id) : undefined}
          // 진행 중인 턴도 수정 가능 (되감기가 먼저 중단)
          onEdit={messageId && actions ? (text) => actions.editAndResend(turn.id, messageId, text) : undefined}
          // 이 메시지까지의 대화로 새 작업 공간 분기 (설계 6.6): 끝난 턴만
          onFork={
            actions?.forkToWorkspace && turn.end && turn.userText
              ? () => actions.forkToWorkspace?.(turn.sourceId ?? messageId, turn.userText ?? "")
              : undefined
          }
        />
      )}
      {opening.map(renderEntry)}
      {answer.length > 0 && <TurnMarker />}
      {answer.map((lane) =>
        lane.kind === "activity" && compact ? (
          <CompactLane
            key={keyOf(lane.entries[0])}
            entries={lane.entries}
            tools={turn.tools}
            pendingIds={pendingIds}
            liveId={streaming ? (lastItem ?? null) : null}
            renderEntry={renderEntry}
          />
        ) : lane.kind === "activity" ? (
          // 활동 레인: 도구 줄·카드 묶음 (카드 사이 8px, 본문과는 글자 크기·표면으로 구분)
          <ActivityLane
            key={keyOf(lane.entries[0])}
            entries={lane.entries}
            tools={turn.tools}
            renderEntry={renderEntry}
          />
        ) : (
          renderEntry(lane.entry)
        ),
      )}
      {turn.end && turn.end.touchedPaths.length > 0 && (
        <TurnChangeSummary turnId={turn.id} paths={turn.end.touchedPaths} />
      )}
      {/* 편집·작성 없이 명령으로만 파일을 바꾼 턴 (npm install 등): 카드 대신 한 줄 (목업 14-03) */}
      {turn.end && turn.end.touchedPaths.length === 0 && <OtherChangesNote turnId={turn.id} touched={[]} standalone />}
      {turn.end && (copyable !== "" || metaParts.length > 0) && <TurnMeta parts={metaParts} text={copyable} />}
      {turn.end?.ending === "interrupted" &&
        (turn.end.crashed ? <HostCrashNotice /> : <InterruptDivider by={turn.end.interruptedBy} />)}
      {turn.end?.failure ? (
        <TurnFailureNotice failure={turn.end.failure} />
      ) : (
        turn.end?.ending === "error" &&
        turn.end.resultText && (
          <p role="alert" className="rounded-lg bg-danger-subtle px-inset-card py-2 text-callout text-fg">
            {turn.end.resultText}
          </p>
        )
      )}
    </article>
  );
});
AssistantTurn.displayName = "AssistantTurn";

import { ThinkingPulse } from "../../components/ui/ThinkingPulse.tsx";
import { dateTimeText } from "#shared/domain/time-text.mts";
import { EmptyState } from "../../components/ui/EmptyState.tsx";
import { SessionStarting } from "./SessionStarting.tsx";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useMemo, useRef, useState } from "react";
import { Kbd } from "../../components/ui/Kbd.tsx";
import { cn } from "../../lib/cn.mts";
import { DelayedLoading } from "../../components/ui/DelayedLoading.tsx";
import { type ChatRetry, type ChatTurn, type ModeMark, useChatStore } from "../../stores/chat.mts";
import { useScopeVisible } from "../../stores/scope.mts";
import { recoveredText, retryCause, retryRemainingSeconds, retryTitle } from "./retry-model.mts";
import { useNow } from "../../lib/use-now.mts";
import { useModeMarks } from "./use-mode-marks.mts";
import { Icon } from "../../theme/icons.tsx";
import type { ApprovalDecision } from "#shared/domain/agent.mts";
import type { RequestId } from "#shared/domain/brand.mts";
import type { QuestionAnswer } from "#shared/domain/question.mts";
import { suggestBranchName } from "#shared/domain/branch.mts";
import { ApprovalDock, type BranchActions } from "./ApprovalCard.tsx";
import type { BranchActions as GitBranchActions } from "../git/use-branch-actions.mts";
import { runAnnouncementOf } from "./run-announcement.mts";
import { AssistantTurn } from "./AssistantTurn.tsx";
import { HistoryBoundary } from "./HistoryBoundary.tsx";
import { type HistoryActions, chatRows, leadingRows, latestSignalOf } from "./history-window.mts";
import { PromptNavigator } from "./PromptNavigator.tsx";
import { ChatFind } from "./ChatFind.tsx";
import { findTurns, stepMatch } from "./chat-find.mts";
import { clearFindHighlights, paintFindHighlights } from "./chat-find-dom.mts";
import { requestComposerFocus } from "../../stores/composer-focus.mts";
import { SHORTCUTS } from "#shared/shortcuts.mts";
import { isChord } from "../../lib/keys.mts";
import { QuestionDock } from "./QuestionCard.tsx";
import { RewindSheet } from "./RewindSheet.tsx";
import { StickyPrompt } from "./StickyPrompt.tsx";
import { promptStatusOf } from "./sticky-prompt.mts";
import { LimitBanner } from "../usage/LimitBanner.tsx";
import { ContextNotice } from "../usage/ContextCost.tsx";
import { ModelSwitchNotice } from "../usage/ModelSwitchNotice.tsx";
import { TodoList } from "./TodoList.tsx";
import { keepToggleInPlace, useFollowScroll } from "./use-follow-scroll.mts";
import { useHookLine } from "./use-hook-line.mts";
import { useHistoryWindow } from "./use-history-window.mts";
import { useStickyPrompt } from "./use-sticky-prompt.mts";
import { Spinner } from "../../components/ui/Spinner.tsx";
import { PonytailInstallNotice } from "../ponytail/PonytailInstallNotice.tsx";

// 턴 높이 추정 (실제 높이는 측정)
const ESTIMATED_TURN = 160;

// 지난 대화 불러오는 중 (목업 10-08): 늦어질 때만 (금방 끝나면 깜빡이지 않게) 사용자 블록·응답 줄·도구 카드 모양 스켈레톤
const SessionLoading: React.FC = () => (
  <DelayedLoading>
    <div
      data-component="SessionLoading"
      role="status"
      className="absolute inset-0 flex flex-col gap-stack-md bg-surface px-inset-content pt-stack-md"
    >
      <p className="mx-auto flex w-full max-w-(--prose-w) items-center gap-2 text-callout text-fg-secondary">
        <Spinner />
        대화를 불러오는 중…
      </p>
      <div aria-hidden className="mx-auto flex w-full max-w-(--prose-w) flex-col gap-stack-md">
        <span data-skeleton className="ml-auto h-control-lg w-1/2 rounded-lg" />
        <span data-skeleton className="h-4 w-3/4 rounded-xs" />
        <span data-skeleton className="h-4 w-2/3 rounded-xs" />
        <span data-skeleton className="h-10 w-full rounded-lg" />
      </div>
    </div>
  </DelayedLoading>
);

// 빈 대화 (목업 EmptyChat·05-01): 예시 프롬프트 카드 없이 안내 3줄 (DS 11.18)
// 대화를 시작할 때 쓰는 것만: 이미 새 대화인데 "새 대화", 입력창이 바로 아래인데 "입력창 포커스"는 쓸모없음
// 첫 글자로 바뀌는 입력 방식(/ 명령 · @ 파일 · # 메모리)은 쳐 보기 전엔 알 수 없어 여기서 알림 — "중단"은 대화 전엔 쓸 일이 없음
const EmptyChat: React.FC = () => (
  <EmptyState
    component="EmptyChat"
    icon="newChat"
    title="무엇을 도와드릴까요?"
    description={
      <ul className="flex flex-col gap-1">
        <li className="flex items-center justify-center gap-2">
          지난 대화 이어가기 <Kbd shortcut="view.sessions" />
        </li>
        <li className="flex items-center justify-center gap-2">
          권한 모드 바꾸기 <Kbd shortcut="chat.cyclePermissionMode" />
        </li>
        <li data-component="InputPrefixHint" className="flex items-center justify-center gap-2">
          명령 · 파일 · 메모리 <Kbd accelerator="/" /> <Kbd accelerator="@" /> <Kbd accelerator="#" />
        </li>
      </ul>
    }
  />
);

// 진행 상태·훅·재시도·오류 (목업 SystemNotice·HookLine)
// 턴이 끝나면 화면 읽기 프로그램에 알림: "실행 중" 표시는 끝나면 사라질 뿐이라 끝을 알 수 없었음 (HIG 접근성)
// 항상 그려 둔 live 영역의 글자만 바꿈 (영역이 새로 생기면 읽지 않음)
const RunAnnouncer: React.FC = () => {
  const running = useChatStore((state) => state.running);
  const ending = useChatStore((state) => state.turns.at(-1)?.end?.ending ?? null);
  return (
    <p data-component="RunAnnouncer" role="status" className="sr-only">
      {runAnnouncementOf(running, ending)}
    </p>
  );
};

/**
 * API 재시도 안내 (목업 05-08): 원인 · 몇 번째/최대 · 남은 초(1초마다), 원인 한 문장
 * 같은 턴에서 재시도가 이어지면 새 줄을 쌓지 않고 이 줄의 숫자만 바뀜
 */
const RetryNotice: React.FC<{ readonly retry: ChatRetry }> = ({ retry }) => {
  // 이번 시도를 받은 시각 (남은 초의 기준): 시도마다 key로 새로 그려 다시 잼
  const [receivedAt] = useState(() => Date.now());
  const now = useNow(1000);
  const seconds = retryRemainingSeconds(retry.delayMs, receivedAt, now);
  return (
    <div data-component="RetryNotice" className="flex flex-col gap-px text-warning">
      <p className="flex items-center gap-2">
        <Icon concept="restart" size={12} />
        <span>{retryTitle(retry)}</span>
        {/* 매초 바뀌는 숫자는 읽기 프로그램에 매번 읽히지 않게 */}
        <span aria-hidden className="numeric">
          · {seconds > 0 ? `${seconds}초 후` : "다시 시도하는 중"}
        </span>
      </p>
      <p className="pl-6 text-caption text-fg-secondary">{retryCause(retry)}</p>
    </div>
  );
};

const SystemNotice: React.FC = () => {
  const status = useChatStore((state) => state.status);
  const retry = useChatStore((state) => state.retry);
  const retryRecovered = useChatStore((state) => state.retryRecovered);
  const error = useChatStore((state) => state.error);
  const running = useChatStore((state) => state.running);
  // 짧은 hook은 숨김 (0.5초마다 깜빡이며 높이를 흔듦), 오래 도는 hook은 진행 줄 자리를 잠시 빌려 씀 — 줄이 새로 생기지 않게
  const hookLine = useHookLine();
  return (
    <div
      data-component="SystemNotice"
      aria-live="polite"
      className="flex flex-col gap-1 text-callout text-fg-secondary"
    >
      {hookLine ? (
        <p data-component="HookLine" className="flex items-center gap-2">
          <Spinner />
          {hookLine}
        </p>
      ) : (
        running &&
        status && (
          <p className="flex items-center gap-2">
            <ThinkingPulse />
            {status}
          </p>
        )
      )}
      {retry && <RetryNotice key={retry.attempt} retry={retry} />}
      {!retry && retryRecovered && (
        <p data-component="RetryRecovered" className="flex items-center gap-2 text-fg-secondary">
          {/* 결과 알림은 circle-check (목업 05 "재시도 성공 후 접힘", DS 9.3 — check는 메뉴·목록 완료 표시) */}
          <Icon concept="resultSuccess" size={12} className="text-success" />
          {recoveredText(retryRecovered)}
        </p>
      )}
      {error && (
        <p role="alert" className="flex items-center gap-2 rounded-lg bg-danger-subtle px-inset-card py-2 text-fg">
          {/* 한도 배너와 같은 문법: 차단 아이콘 + 문장 (색만으로 오류를 알리지 않음) */}
          <Icon concept="blocked" size={12} className="shrink-0 text-danger" />
          {error.message}
        </p>
      )}
    </div>
  );
};

// 표시용 시각 (24시간 HH:MM)
const clockOf = (at: number): string =>
  new Date(at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });

// 되감기 구분선 (M4-08, DS 11.21): "여기로 되감음 · 14:02 · 파일은 그대로"
const RewindMark: React.FC<{ readonly at: number }> = ({ at }) => (
  <div data-component="RewindMark" className="flex items-center gap-2 pt-stack-md text-caption text-fg-tertiary">
    <span className="h-px flex-1 bg-separator" />
    {/* 무엇을 되감았는지 (목업 14-07 "대화와 코드"): 이 앱의 되감기는 대화만이라 파일이 그대로임을 함께 */}
    여기로 되감음 · {clockOf(at)} · 파일은 그대로
    <span className="h-px flex-1 bg-separator" />
  </div>
);

// 전체 허용 모드 기록 (목업 06-10b): 켬은 danger 안내(언제부터 승인 없이 실행했는지), 끔은 조용한 구분선

const ModeMarks: React.FC<{ readonly marks: readonly ModeMark[] | undefined }> = ({ marks }) =>
  marks?.map((mark) =>
    mark.on ? (
      <div
        key={mark.at}
        data-component="ModeMark"
        data-on=""
        className="mt-stack-md flex gap-3 rounded-lg bg-danger-subtle px-inset-card py-3 text-callout"
      >
        <Icon concept="bypassPermissions" size={16} className="shrink-0 text-danger" />
        <div className="flex min-w-0 flex-col gap-1">
          <p className="font-semibold text-danger">전체 허용 모드를 켰습니다 · {clockOf(mark.at)}</p>
          <p className="text-fg">Claude가 승인 없이 실행합니다. 설정 바에서 언제든 되돌릴 수 있습니다.</p>
        </div>
      </div>
    ) : (
      <div
        key={mark.at}
        data-component="ModeMark"
        className="flex items-center gap-2 pt-stack-md text-caption text-fg-tertiary"
      >
        <span className="h-px flex-1 bg-separator" />
        전체 허용 모드를 껐습니다 · {clockOf(mark.at)}
        <span className="h-px flex-1 bg-separator" />
      </div>
    ),
  ) ?? null;

/**
 * 이어가기 구분선 (M3-03, 목업 10-07b): 위는 JSONL에서 불러온 지난 대화 — 언제까지의 대화인지(오래된 맥락인지 알게)
 * 보관한 대화는 읽기 전용이라 "여기서 이어감" 대신 그렇다고 (목업 10-06b, 입력창 자리의 보관 해제 막대와 같은 말)
 */
const ResumeDivider: React.FC<{ readonly archived: boolean }> = ({ archived }) => {
  const endedAt = useChatStore((state) => state.resumed?.endedAt ?? null);
  const now = useNow();
  const until = endedAt === null ? "이전 대화" : `${dateTimeText(endedAt, now)}까지의 대화`;
  return (
    <div data-component="ResumeDivider" className="flex items-center gap-2 pt-stack-md text-caption text-fg-tertiary">
      <span className="h-px flex-1 bg-separator" />
      <span className="numeric">
        {until} · {archived ? "보관함 · 읽기 전용" : "여기서 이어감"}
      </span>
      <span className="h-px flex-1 bg-separator" />
    </div>
  );
};

/**
 * 대화 패널 (M2-08, 목업 ChatPanel): 턴 단위 가상 스크롤, 산문은 입력창 폭, 코드·diff·표는 넓은 열
 * 바닥에 있으면 새 내용을 따라 내려가고, 사용자가 위로 올리면 멈추고 "최신으로" 버튼
 */
export const ChatPanel: React.FC<{
  readonly composer: React.ReactNode;
  readonly onDecide: (requestId: RequestId, decision: ApprovalDecision) => void;
  // 질문 답 (null이면 건너뛰기, M0-S15)
  readonly onAnswer: (requestId: RequestId, answer: QuestionAnswer | null) => void;
  // 보호 브랜치 경고에서 새 브랜치 만들기 (M4-07)
  // 보호 브랜치 경고의 새 브랜치 만들기·전환 (브랜치 메뉴와 같은 명령)
  readonly branchOps?: GitBranchActions;
  // 사전 점검을 통과하지 못하면 빈 대화 대신 안내 (M2-13)
  readonly preflight?: React.ReactNode;
  // 긴 대화 숨김: 창 밖 턴 불러오기·프롬프트 목록
  readonly history?: HistoryActions;
  // 대화 헤더 (제목·상태): 작업 목록·고정 프롬프트보다 위
  readonly header?: React.ReactNode;
  // 보관한 대화를 열었음 (읽기 전용, 목업 10-06b)
  readonly archived?: boolean;
  // 대화 첫 메시지 위 (작업 맥락 블록, 목업 24-08)
  readonly intro?: React.ReactNode;
}> = ({
  composer,
  onDecide,
  onAnswer,
  preflight,
  branchOps,
  history: historyActions,
  header,
  archived = false,
  intro,
}) => {
  // 대화 제목(첫 메시지)으로 브랜치 이름 제안 (DS 11.28). 창 밖으로 빠졌으면 기억해 둔 첫 프롬프트
  const firstPrompt = useChatStore(
    (state) => state.history?.firstPrompt ?? state.turns.find((turn) => turn.userText)?.userText ?? "",
  );
  const branchActions: BranchActions | undefined = branchOps
    ? { suggestion: suggestBranchName(firstPrompt), ops: branchOps }
    : undefined;
  const approvals = useChatStore((state) => state.approvals);
  const questions = useChatStore((state) => state.questions);
  // 숨긴 작업 공간(들어가지 않음)은 스트리밍 조각마다 대화 전체를 다시 그리지 않음: 마지막으로 그린 턴을 유지하다 보이면 따라잡음
  // (그리드 칸은 ChatCell이 스토어를 따로 읽으므로 그대로 실시간)
  const visible = useScopeVisible();
  const shownTurns = useRef<readonly ChatTurn[] | null>(null);
  const turns = useChatStore((state) => (visible ? state.turns : (shownTurns.current ?? state.turns)));
  useEffect(() => {
    // 처음부터 숨긴 채 마운트된 경우(그리드로 열림)도 첫 그림에서 멈춤
    (visible || shownTurns.current === null) && (shownTurns.current = turns);
  }, [visible, turns]);
  const running = useChatStore((state) => state.running);
  // 첫 메시지를 보냈지만 세션이 아직 시작 전 (보낸 메시지는 대기열에 있음)
  const queued = useChatStore((state) => state.queued);
  const sessionStarted = useChatStore((state) => state.session !== null);
  const starting = turns.length === 0 && queued.length > 0 && !running && !sessionStarted;
  const resumedCount = useChatStore((state) => state.resumed?.turnCount ?? 0);
  const rewound = useChatStore((state) => state.rewound);
  const loadingSession = useChatStore((state) => state.loadingSession);
  useModeMarks();
  const before = useChatStore((state) => state.history?.before ?? 0);
  const after = useChatStore((state) => state.history?.after ?? 0);
  // 과거 보기 중이면 최신 창의 마지막 턴 (따라가기 기준이 과거 창으로 바뀌지 않게)
  const parkedTail = useChatStore((state) => state.history?.parked?.turns.at(-1)?.id ?? null);
  const jumped = useChatStore((state) => state.history?.parked != null);
  const rows = useMemo(() => chatRows(turns, { before, after, jumped }), [turns, before, after, jumped]);
  const lead = leadingRows(rows);
  const scrollRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Virtual은 매 렌더 새 함수를 반환하는 것이 정상
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ESTIMATED_TURN,
    // 앞에 턴이 붙어도 측정한 높이가 같은 턴에 남도록 index 대신 턴 id
    getItemKey: (index) => rows[index]?.key ?? index,
    overscan: 4,
  });
  // 내용 높이(측정 반영)가 바뀔 때마다 따라감: 도구 결과·출력 펼침처럼 텍스트가 아닌 변화도 포함
  // 대화 끝이 바뀌는 신호: 마지막 턴의 항목 수·마지막 글 길이·끝남 (읽는 중 "새 응답" 알림, 목업 05-11)
  const contentSignal = useChatStore((state) => latestSignalOf(visible ? state.turns : turns));
  const follow = useFollowScroll(
    scrollRef,
    virtualizer.getTotalSize(),
    parkedTail ?? turns.at(-1)?.id ?? null,
    contentSignal,
  );
  // 상단 줄이 속한 턴의 프롬프트를 고정 (스크롤 위치·내용 높이로 다시 계산)
  const sticky = useStickyPrompt(scrollRef, virtualizer, turns, virtualizer.getTotalSize(), lead);
  const stickyIndex = sticky.index;
  const stickyTurn = stickyIndex === null ? undefined : turns[stickyIndex];
  const windowed = useHistoryWindow({
    scrollRef,
    virtualizer,
    rows,
    lead,
    turns,
    running,
    jumped,
    follow,
    actions: historyActions,
  });
  const onScroll = (): void => {
    follow.onScroll();
    sticky.onScroll();
  };
  // 고정 헤더를 누르면 원래 말풍선으로: 따라가기를 멈춰야 스트리밍 중에도 끌려 내려가지 않음
  const jumpToPrompt = (index: number): void => {
    follow.hold();
    virtualizer.scrollToIndex(index + lead, { align: "start" });
  };
  // 대화에서 찾기 (⌘F, 대화 패널 안): 불러온 턴의 사용자 메시지·본문에서 찾고 턴 단위로 이동
  const [find, setFind] = useState<{
    readonly open: boolean;
    readonly query: string;
    readonly current: number;
    readonly focus: number;
  }>({ open: false, query: "", current: 0, focus: 0 });
  const findMatches = useMemo(() => (find.open ? findTurns(turns, find.query) : []), [find.open, turns, find.query]);
  const findCurrent = Math.min(find.current, Math.max(findMatches.length - 1, 0));
  const findTurn = findMatches[findCurrent] ?? null;
  // 결과 턴으로 이동: 따라가기를 멈춰야 스트리밍 중에도 끌려 내려가지 않음
  useEffect(() => {
    findTurn !== null && follow.hold();
    findTurn !== null && virtualizer.scrollToIndex(findTurn + lead, { align: "center" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 결과가 바뀔 때만 이동 (스크롤할 때마다 다시 끌어오지 않게)
  }, [findTurn, find.query]);
  // 강조: 그려진 행이 바뀔 때마다(스크롤·측정) 다시 칠함
  const renderedRows = virtualizer
    .getVirtualItems()
    .map((item) => item.index)
    .join(",");
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const current =
        findTurn === null ? null : (scrollRef.current?.querySelector(`[data-index="${findTurn + lead}"]`) ?? null);
      find.open ? paintFindHighlights(scrollRef.current, current, find.query) : clearFindHighlights();
    });
    return () => cancelAnimationFrame(frame);
  }, [find.open, find.query, findTurn, lead, renderedRows]);
  useEffect(() => clearFindHighlights, []);
  const closeFind = (): void => {
    setFind((state) => ({ ...state, open: false }));
    requestComposerFocus();
  };
  // 편집기(Monaco)는 대화 패널 밖이라 그쪽 ⌘F는 그대로
  const onFindKey = (event: React.KeyboardEvent): void => {
    // 키는 단축키 단일 원천에서 (설정 › 단축키에 "대화에서 찾기"로 보임)
    const open = SHORTCUTS["chat.find"].keys.some(([key]) => key !== undefined && isChord(event, key));
    open && event.preventDefault();
    open && setFind((state) => ({ ...state, open: true, focus: state.focus + 1 }));
  };

  // 프롬프트 목록에서 지금 창에 있는 턴 구분 (고르면 바로 이동, 아니면 불러온 뒤 이동)
  const loadedPrompts = useMemo(
    () => new Set(turns.flatMap((turn) => (turn.sourceId ? [turn.sourceId] : []))),
    [turns],
  );

  return (
    <div data-component="ChatPanel" className="flex min-h-0 flex-1 flex-col" onKeyDown={onFindKey}>
      {header}
      <RunAnnouncer />
      <RewindSheet />
      <TodoList />
      {windowed.listOpen && (
        <PromptNavigator
          load={windowed.listPrompts}
          loaded={loadedPrompts}
          onChoose={windowed.choosePrompt}
          onClose={windowed.closeList}
        />
      )}
      {/* 지난 대화를 고르면 지금 화면은 바로 흐려지고, 늦어지면 불러오는 중 화면으로 덮음 (목업 10-08) */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          aria-busy={loadingSession !== null || undefined}
          className={cn(
            "flex min-h-0 flex-1 flex-col transition-opacity duration-(--duration-fast)",
            loadingSession !== null && "pointer-events-none opacity-40",
          )}
        >
          {turns.length === 0 ? (
            (preflight ?? (starting ? <SessionStarting queued={queued} /> : <EmptyChat />))
          ) : (
            // 고정 헤더는 스크롤 요소 밖에 겹쳐 둠 (스크롤 내용과 함께 움직이지 않게)
            <div className="relative flex min-h-0 flex-1 flex-col">
              {find.open && (
                <ChatFind
                  query={find.query}
                  onQueryChange={(query) => setFind((state) => ({ ...state, query, current: 0 }))}
                  count={findMatches.length}
                  current={findCurrent}
                  onStep={(step) =>
                    setFind((state) => ({ ...state, current: stepMatch(findCurrent, findMatches.length, step) }))
                  }
                  onClose={closeFind}
                  focusToken={find.focus}
                />
              )}
              {stickyIndex !== null && stickyTurn && stickyTurn.userText !== null && (
                <StickyPrompt
                  // 턴이 바뀌면 새로 그려 펼침 상태를 비움
                  key={stickyTurn.id}
                  text={stickyTurn.userText}
                  attachmentCount={stickyTurn.userAttachments.length}
                  status={promptStatusOf(stickyTurn, running && stickyIndex === turns.length - 1)}
                  onJump={() => jumpToPrompt(stickyIndex)}
                  onOpenList={historyActions ? windowed.openList : undefined}
                />
              )}
              <div
                ref={scrollRef}
                data-component="ChatScroll"
                onScroll={onScroll}
                // 펼침·접기는 누른 자리 그대로: 바닥 따라가기를 멈추고 누른 요소를 제자리에 (펼칠 때마다 항목이 오르내리지 않게)
                onClickCapture={(event) => keepToggleInPlace(event.currentTarget, event.target) && follow.hold()}
                className="relative min-h-0 flex-1 overflow-y-auto"
              >
                <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
                  {virtualizer.getVirtualItems().map((item) => {
                    const row = rows[item.index];
                    const turn = row?.kind === "turn" ? turns[row.index] : undefined;
                    // 턴 행: 산문·코드·diff·표 모두 입력창과 같은 폭 (넓혀 보니 레이아웃을 벗어나 보였음)
                    return row ? (
                      <div
                        key={row.key}
                        ref={virtualizer.measureElement}
                        data-index={item.index}
                        className="absolute inset-x-0 px-inset-content"
                        style={{ transform: `translateY(${item.start}px)` }}
                      >
                        <div className="mx-auto w-full max-w-(--prose-w)">
                          {row.kind === "turn" && turn ? (
                            <>
                              {/* 앞쪽 창이 숨겨져 있으면 첫 메시지가 아님 */}
                              {intro && row.index === 0 && before === 0 && <div className="pb-stack-md">{intro}</div>}
                              <ModeMarks marks={turn.modeMarksBefore} />
                              <AssistantTurn
                                turn={turn}
                                streaming={running && row.index === turns.length - 1}
                                restored={row.index < resumedCount}
                              />
                              <ModeMarks marks={turn.modeMarks} />
                              {row.index === resumedCount - 1 && <ResumeDivider archived={archived} />}
                              {rewound && row.index === rewound.turnCount - 1 && <RewindMark at={rewound.at} />}
                            </>
                          ) : row.kind !== "turn" ? (
                            <HistoryBoundary
                              side={row.kind}
                              count={row.count}
                              loading={row.kind === "before" ? windowed.loading === "older" : false}
                              onLoad={row.kind === "before" ? windowed.loadOlder : windowed.showLatest}
                              onOpenList={windowed.openList}
                            />
                          ) : null}
                        </div>
                      </div>
                    ) : null;
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
        {loadingSession !== null && <SessionLoading key={loadingSession} />}
      </div>
      <div className="relative mx-auto flex w-full max-w-content-max flex-col gap-stack-xs px-inset-content pb-inset-card">
        {/* 과거 보기 중에는 아래 경계의 "최신 대화로"만 (같은 동작 버튼이 겹치지 않게) */}
        {!follow.following && !jumped && turns.length > 0 && (
          <button
            type="button"
            data-component="JumpToLatest"
            onClick={windowed.showLatest}
            // 떠 있는 캡슐 (DS 5.4 Regular): 입력 영역 위 12px. hover는 유리 대신 불투명 표면으로 밝힘
            className={cn(
              "absolute bottom-full left-1/2 mb-stack-md flex h-control-md -translate-x-1/2 items-center gap-2 rounded-full px-5",
              "text-callout font-medium text-fg-secondary glass-l3-sm transition-colors",
              "hover:bg-surface-raised hover:text-fg active:bg-surface-sunken",
            )}
          >
            {/* 읽는 동안 아래에 새 응답이 오면 accent 점 + "새 응답" (목업 05-11) — 아니면 그냥 "최신으로" */}
            {follow.unseen && (
              <span data-component="JumpToLatestDot" aria-hidden className="size-2 shrink-0 rounded-full bg-accent" />
            )}
            <Icon concept="dropdown" size={12} />
            {follow.unseen ? "새 응답" : "최신으로"}
          </button>
        )}
        <SystemNotice />
        <LimitBanner />
        <ModelSwitchNotice />
        <ContextNotice />
        {/* 홍보성 안내는 결정을 기다리는 동안 숨김: 도구 카드와 승인·질문 카드 사이에 끼면 둘의 연결이 끊김 */}
        {approvals.length === 0 && questions.length === 0 && <PonytailInstallNotice />}
        <QuestionDock questions={questions} onAnswer={(question, answer) => onAnswer(question.requestId, answer)} />
        <ApprovalDock
          approvals={approvals}
          onDecide={(approval, decision) => onDecide(approval.requestId, decision)}
          {...(branchActions ? { branchActions } : {})}
        />
        {composer}
      </div>
    </div>
  );
};

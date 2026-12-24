import { useMemo, useState } from "react";
import { COST_LABEL, useBillingStore } from "../../stores/billing.mts";
import {
  type SessionTotals,
  type UsageLevel,
  contextLevelOf,
  contextNoticeLevel,
  contextPercent,
  formatCost,
  formatTokens,
  sessionTotals,
} from "#shared/domain/usage.mts";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/Popover.tsx";
import { cn } from "../../lib/cn.mts";
import { useChatStore } from "../../stores/chat.mts";
import { Kbd } from "../../components/ui/Kbd.tsx";
import { Icon } from "../../theme/icons.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { useTurnActions } from "../chat/turn-actions.mts";
import { COMPACTING_STATUS } from "#shared/domain/agent.mts";

const TEXT: Readonly<Record<UsageLevel, string>> = {
  normal: "text-fg-secondary",
  warning: "text-warning",
  danger: "text-danger",
  unknown: "text-fg-tertiary",
};

// 끝난 턴의 누적 (턴 목록이 바뀔 때만 다시 계산)
// 긴 대화 숨김: 창에서 빠진 라이브 턴 합 + 최신 창 (과거 보기 중이면 보관한 최신 창, 지난 턴은 사용량 0)
export const useSessionTotals = (): SessionTotals => {
  const turns = useChatStore((state) => state.history?.parked?.turns ?? state.turns);
  const hidden = useChatStore((state) => state.history?.hiddenUsage ?? null);
  return useMemo(
    () => sessionTotals([...(hidden ? [hidden] : []), ...turns.flatMap((turn) => (turn.end ? [turn.end] : []))]),
    [turns, hidden],
  );
};

// 12px 원형 게이지 (DS 11.11)
const Ring: React.FC<{ readonly percent: number }> = ({ percent }) => (
  <svg aria-hidden viewBox="0 0 12 12" className="size-3 -rotate-90">
    <circle cx="6" cy="6" r="5" fill="none" strokeWidth="2" className="stroke-separator" />
    <circle
      cx="6"
      cy="6"
      r="5"
      fill="none"
      strokeWidth="2"
      pathLength={100}
      strokeDasharray={`${percent} 100`}
      className="stroke-current"
    />
  </svg>
);

const Row: React.FC<{ readonly label: string; readonly value: string }> = ({ label, value }) => (
  <p className="flex justify-between gap-stack-lg">
    <span className="text-fg-secondary">{label}</span>
    <span className="numeric">{value}</span>
  </p>
);

/**
 * 컨텍스트 안내 (목업 05-13): 70% 이상 warning · 90% 이상 danger 한 줄 — 원인 + 바로 할 수 있는 동작
 * [/compact 실행]은 입력창에 넣지 않고 바로 보냄, [새 대화]는 ⌘N. warning만 이 대화에서 닫을 수 있음
 */
export const ContextNotice: React.FC = () => {
  const totals = useSessionTotals();
  const percent = contextPercent(totals.context);
  const actions = useTurnActions();
  const running = useChatStore((state) => state.running);
  const sessionId = useChatStore((state) => state.session?.id ?? state.resumed?.sessionId ?? null);
  // "다시 보지 않기"를 누른 대화 (다른 대화로 가면 다시 보임)
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  const level = contextNoticeLevel(percent, dismissedFor !== null && dismissedFor === sessionId);
  // 이미 요약하는 중이면 "요약하면 이어갈 수 있습니다"는 맞지 않음 (진행 글이 대신 알림)
  const compacting = useChatStore((state) => state.status === COMPACTING_STATUS);
  return level && !compacting ? (
    // 상태 바 ctx 항목과 같은 수준 색 (같은 상태를 다른 색으로 보이지 않게)
    <div
      data-component="ContextNotice"
      data-level={level}
      role="status"
      className={cn(
        "flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg px-inset-card py-2 text-callout text-fg",
        level === "danger" ? "bg-danger-subtle" : "bg-warning-subtle",
      )}
    >
      <Icon concept="warning" size={12} className={cn("shrink-0", TEXT[level])} />
      {/* 버튼은 문장 바로 뒤 (넓은 창에서 문장과 동작이 멀어지지 않게) */}
      <span className="min-w-0">
        컨텍스트의 <span className="font-semibold numeric">{percent}%</span>를 사용했습니다 · 요약하면 이 대화를 이어갈
        수 있습니다
      </span>
      {actions?.sendMessage && (
        <Button
          size="sm"
          disabled={running}
          title={running ? "응답이 끝난 뒤 요약할 수 있습니다" : "지금까지의 대화를 요약 (/compact)"}
          onClick={() => actions.sendMessage?.("/compact")}
        >
          <span className="font-mono">/compact</span> 실행
        </Button>
      )}
      {actions?.newChat && (
        <Button variant="plain" size="sm" onClick={actions.newChat}>
          새 대화
          <Kbd shortcut="chat.new" />
        </Button>
      )}
      {level === "warning" && sessionId && (
        <IconButton icon="close" label="이 대화에서 다시 보지 않기" onClick={() => setDismissedFor(sessionId)} />
      )}
    </div>
  ) : null;
};

/**
 * 컨텍스트·비용 (M5-02, DS 11.14, US-03·06): 상태 바 "컨텍스트 18% · $0.42" + 상세 팝오버
 */
export const ContextCostItem: React.FC = () => {
  const totals = useSessionTotals();
  const percent = contextPercent(totals.context);
  const level = contextLevelOf(percent);
  // 구독 로그인이면 비용은 청구되지 않는 환산값이라 상태 바에 내세우지 않음 (팝오버에만 참고로)
  const billing = useBillingStore((state) => state.mode);
  const showCost = billing !== "subscription";
  const tokens = totals.inputTokens + totals.cacheReadTokens + totals.cacheCreationTokens + totals.outputTokens;
  const hasTurns = totals.costUsd > 0 || totals.inputTokens > 0;
  return hasTurns || percent !== null ? (
    <Popover>
      <PopoverTrigger
        data-component="ContextCostItem"
        // 이름이 내용을 덮으므로 값까지 (이름만 있으면 읽기 프로그램이 퍼센트·비용을 읽지 않았음)
        aria-label={[
          percent !== null ? `컨텍스트 ${percent}% 사용` : null,
          showCost ? `대화 ${COST_LABEL[billing]} ${formatCost(totals.costUsd)}` : null,
          !showCost && percent === null ? `토큰 ${formatTokens(tokens)}` : null,
        ]
          .filter(Boolean)
          .join(", ")}
        className="flex h-full items-center gap-2 rounded-xs px-1 hover:bg-hover"
      >
        {percent !== null && (
          <span className={cn("flex items-center gap-1", TEXT[level])}>
            <Ring percent={percent} />
            {/* 상태 바 라벨은 한국어(DS 11.14 v0.3 "5시간"·"주간"), 입력창 경고 "컨텍스트 92% 사용"과 같은 말 */}
            컨텍스트 {percent}%
          </span>
        )}
        {showCost && <span>{formatCost(totals.costUsd)}</span>}
        {!showCost && percent === null && <span>토큰 {formatTokens(tokens)}</span>}
      </PopoverTrigger>
      <PopoverContent data-component="ContextCostPopover" aria-label="컨텍스트와 비용 상세">
        <p className="font-semibold">이 대화</p>
        {totals.context && (
          <Row
            label="컨텍스트"
            value={`${formatTokens(totals.context.usedTokens)} / ${formatTokens(totals.context.windowTokens)} (${percent}%)`}
          />
        )}
        <Row label="입력 토큰" value={formatTokens(totals.inputTokens)} />
        <Row label="출력 토큰" value={formatTokens(totals.outputTokens)} />
        <Row label="캐시 읽기" value={formatTokens(totals.cacheReadTokens)} />
        <Row label="캐시 쓰기" value={formatTokens(totals.cacheCreationTokens)} />
        <Row label={COST_LABEL[billing]} value={formatCost(totals.costUsd)} />
        {level === "danger" && (
          <p role="status" className={TEXT.danger}>
            컨텍스트가 거의 찼습니다. <code className="font-mono text-code">/compact</code>를 보내거나 새 대화(⌘N)를
            시작하세요.
          </p>
        )}
        {billing !== "api" && (
          <p className="text-caption text-fg-secondary">
            {billing === "subscription"
              ? "구독 요금제라 토큰 단위로 청구되지 않습니다. API로 썼다면의 참고값입니다."
              : "구독 요금제에서는 실제 청구액이 아닌 참고용 추정치입니다."}
          </p>
        )}
      </PopoverContent>
    </Popover>
  ) : null;
};

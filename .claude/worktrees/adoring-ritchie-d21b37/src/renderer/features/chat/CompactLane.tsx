import { useMemo, useState } from "react";
import type { ChatTurn } from "../../stores/chat.mts";
import { cn } from "../../lib/cn.mts";
import { Icon } from "../../theme/icons.tsx";
import { ToolLine } from "./ToolLine.tsx";
import { type RenderItem, laneSummaryLabel, summarizeLane } from "./tool-groups.mts";

type CompactLaneProps = {
  readonly entries: readonly RenderItem[];
  readonly tools: ChatTurn["tools"];
  // 승인 대기 중인 도구 id (접어도 보여 줌)
  readonly pendingIds: readonly string[];
  // 펼쳤을 때 원래 레인 그리기
  readonly renderEntry: (entry: RenderItem) => React.ReactNode;
};

/**
 * 간결히 보기의 활동 레인 (백로그 6): 요약 한 줄, 누르면 이 레인만 펼침
 * 접어도 실패·승인 대기·진행 중인 도구는 한 줄씩 보여 줌
 */
export const CompactLane: React.FC<CompactLaneProps> = ({ entries, tools, pendingIds, renderEntry }) => {
  const [expanded, setExpanded] = useState(false);
  const summary = useMemo(() => summarizeLane(entries, tools), [entries, tools]);
  const pending = Object.values(tools).filter(
    (tool) => pendingIds.includes(tool.toolUseId) && !summary.failed.includes(tool),
  );
  const working = summary.running.filter((tool) => !pending.includes(tool));
  const visible = [...summary.failed, ...pending, ...working];
  return (
    <div data-component="CompactLane" className="flex flex-col gap-stack-sm">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
        className="flex min-h-control-sm items-center gap-2 self-start rounded-md text-callout text-fg-secondary hover:text-fg"
      >
        <Icon
          concept="expand"
          size={12}
          className={cn("transition-transform duration-(--duration-fast) ease-standard", expanded && "rotate-90")}
        />
        <span data-component="ActivitySummary">{laneSummaryLabel(summary)}</span>
        {/* 승인 대기만 남았으면 돌지 않음 (작업 중이 아니라 사용자를 기다리는 중) */}
        {working.length > 0 && <Icon concept="spinner" size={12} className="animate-spin" />}
      </button>
      {expanded
        ? entries.map(renderEntry)
        : visible.map((tool) => <ToolLine key={tool.toolUseId} entry={tool} waiting={pending.includes(tool)} />)}
    </div>
  );
};

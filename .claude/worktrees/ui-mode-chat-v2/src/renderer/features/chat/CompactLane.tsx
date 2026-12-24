import { useMemo, useState } from "react";
import type { ChatTurn } from "../../stores/chat.mts";
import { cn } from "../../lib/cn.mts";
import { Icon } from "../../theme/icons.tsx";
import { useTurnActions } from "./turn-actions.mts";
import { COLLAPSED_IMAGE_LIMIT, ToolImages } from "./ToolImages.tsx";
import { type RenderItem, laneActivityLabel, laneSummaryLabel, summarizeLane } from "./tool-groups.mts";
import { Spinner } from "../../components/ui/Spinner.tsx";

type CompactLaneProps = {
  readonly entries: readonly RenderItem[];
  readonly tools: ChatTurn["tools"];
  // 승인 대기 중인 도구 id (그룹 이름에 "승인 대기")
  readonly pendingIds: readonly string[];
  // 지금 스트리밍 중인 항목 id (생각 중이면 그룹 이름에 "생각 중")
  readonly liveId: string | null;
  // 펼쳤을 때 원래 레인 그리기
  readonly renderEntry: (entry: RenderItem) => React.ReactNode;
};

/**
 * 간결히 보기의 활동 레인 (백로그 6): 도구·thinking 묶음을 요약 한 줄로, 누르면 이 레인만 펼침
 * 진행 중이면 그룹 이름이 지금 하는 일(승인 대기·생각 중·진행 중인 도구), 끝나면 종류별 개수. 실패는 요약 줄에 개수로
 */
export const CompactLane: React.FC<CompactLaneProps> = ({ entries, tools, pendingIds, liveId, renderEntry }) => {
  const [expanded, setExpanded] = useState(false);
  const summary = useMemo(() => summarizeLane(entries, tools), [entries, tools]);
  const root = useTurnActions()?.root;
  const live = entries.some(
    (entry) => entry.kind === "item" && entry.item.kind === "block" && entry.item.id === liveId,
  );
  // 승인 대기는 아직 결과가 없으므로 이 레인의 진행 중 도구 안에 있음
  const working = summary.running.some((tool) => !pendingIds.includes(tool.toolUseId));
  const activity = laneActivityLabel(summary.running, pendingIds, live, root);
  // 축소본은 접혀 있을 때만 여기서 (펼치면 도구마다 그 아래에)
  const laneTools = useMemo(
    () =>
      entries
        .flatMap((entry) => (entry.kind === "reads" ? entry.ids : entry.item.kind === "tool" ? [entry.item.id] : []))
        .flatMap((id) => (tools[id] ? [tools[id]] : [])),
    [entries, tools],
  );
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
        <span data-component="ActivitySummary" className="min-w-0 truncate">
          {activity ?? laneSummaryLabel(summary)}
        </span>
        {summary.failed.length > 0 && <span className="text-danger">실패 {summary.failed.length}</span>}
        {/* 승인 대기만 남았으면 돌지 않음 (작업 중이 아니라 사용자를 기다리는 중) */}
        {(working || live) && <Spinner />}
      </button>
      {expanded ? entries.map(renderEntry) : <ToolImages tools={laneTools} limit={COLLAPSED_IMAGE_LIMIT} />}
    </div>
  );
};

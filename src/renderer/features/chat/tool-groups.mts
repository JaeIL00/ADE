import { type ChatItem, type ChatTool, type ChatTurn, toolFailed } from "../../stores/chat.mts";
import { describeTool } from "./tool-summary.mts";

// 한 줄로 묶을 조회 도구 수 (목업: Read/Grep 3개 이상 연속, P3)
const GROUP_MIN = 3;

// 조회 묶음·활동 레인에 넣지 않는 도구: 서브에이전트, 질문(대화처럼 따로 그림)
const isOwnLine = (tool: ChatTool | undefined): boolean =>
  tool?.tool.kind === "task" || tool?.tool.kind === "askUserQuestion";

export type RenderItem =
  { readonly kind: "item"; readonly item: ChatItem } | { readonly kind: "reads"; readonly ids: readonly string[] };

/**
 * 턴 항목 → 그릴 항목: 서브에이전트 도구는 부모 카드 아래로 빼고, 연속 조회 도구 3개 이상은 한 줄로
 */
export const renderItems = (turn: Pick<ChatTurn, "items" | "tools">): readonly RenderItem[] => {
  const topLevel = turn.items.filter((item) => item.kind !== "tool" || !turn.tools[item.id]?.parentToolUseId);
  const isRead = (item: ChatItem): boolean =>
    item.kind === "tool" && turn.tools[item.id]?.risk === "R0" && !isOwnLine(turn.tools[item.id]);
  // 조회가 아닌 항목은 혼자 한 묶음이므로, 묶음의 첫 항목만 보면 조회 묶음인지 알 수 있음
  const runs = topLevel.reduce<ChatItem[][]>((acc, item) => {
    const last = acc.at(-1);
    const first = last?.[0];
    last && first && isRead(item) && isRead(first) ? last.push(item) : acc.push([item]);
    return acc;
  }, []);
  return runs.flatMap((run): readonly RenderItem[] =>
    run.length >= GROUP_MIN && run.every(isRead)
      ? [{ kind: "reads", ids: run.map((item) => item.id) }]
      : run.map((item) => ({ kind: "item", item })),
  );
};

// 질문 도구 (활동 레인 대신 대화처럼 그림)
export const isQuestionEntry = (entry: RenderItem, tools: ChatTurn["tools"]): boolean =>
  entry.kind === "item" && entry.item.kind === "tool" && tools[entry.item.id]?.tool.kind === "askUserQuestion";

// 레인 (UX 1): 연속 도구·조회 묶음은 활동 레인 하나, 본문·thinking은 따로
export type Lane =
  | { readonly kind: "activity"; readonly entries: readonly RenderItem[] }
  | { readonly kind: "single"; readonly entry: RenderItem };

const isActivity = (entry: RenderItem): boolean => entry.kind === "reads" || entry.item.kind === "tool";

/**
 * 그릴 항목 → 레인: 이웃한 도구 항목을 하나의 활동 레인으로 묶음
 * @param joins - 도구 사이에 끼어도 레인을 끊지 않을 항목 (간결히 보기의 thinking). 도구 없이 이것만 모인 레인은 풀어 둠
 * @param alone - 도구여도 레인에 넣지 않고 따로 그릴 항목 (질문)
 */
export const toLanes = (
  entries: readonly RenderItem[],
  joins: (entry: RenderItem) => boolean = () => false,
  alone: (entry: RenderItem) => boolean = () => false,
): readonly Lane[] => {
  // 만드는 동안만 항목을 덧붙일 수 있는 레인 (밖으로는 읽기 전용 Lane으로 나감)
  type Building = { readonly kind: "activity"; readonly entries: RenderItem[] } | Extract<Lane, { kind: "single" }>;
  const lanes = entries.reduce<Building[]>((acc, entry) => {
    const last = acc.at(-1);
    alone(entry) || (!isActivity(entry) && !joins(entry))
      ? acc.push({ kind: "single", entry })
      : last?.kind === "activity"
        ? last.entries.push(entry)
        : acc.push({ kind: "activity", entries: [entry] });
    return acc;
  }, []);
  return lanes.flatMap((lane): readonly Lane[] =>
    lane.kind === "activity" && !lane.entries.some(isActivity)
      ? lane.entries.map((entry) => ({ kind: "single", entry }))
      : [lane],
  );
};

/**
 * 턴 맨 앞의 메시지(첫 메시지와 함께 시작함)와 그 뒤의 응답을 나눔
 */
export const splitOpening = (
  lanes: readonly Lane[],
): { readonly opening: readonly RenderItem[]; readonly answer: readonly Lane[] } => {
  const isMessage = (lane: Lane): boolean =>
    lane.kind === "single" && lane.entry.kind === "item" && lane.entry.item.kind === "message";
  const found = lanes.findIndex((lane) => !isMessage(lane));
  const from = found < 0 ? lanes.length : found;
  return {
    opening: lanes.slice(0, from).flatMap((lane) => (lane.kind === "single" ? [lane.entry] : [])),
    answer: lanes.slice(from),
  };
};

// 활동 레인 요약 (백로그 6, 간결히 보기): 종류별 개수와 따로 보여 줄 도구
export type LaneSummary = {
  readonly total: number;
  readonly commands: number;
  readonly edits: number;
  readonly reads: number;
  readonly others: number;
  // 레인에 함께 묶인 thinking 블록 수 (간결히 보기)
  readonly thinking: number;
  // 접어도 보여 줄 도구: 실패, 진행 중
  readonly failed: readonly ChatTool[];
  readonly running: readonly ChatTool[];
};

type Category = "commands" | "edits" | "reads" | "others";

const categoryOf = (tool: ChatTool): Category =>
  tool.tool.kind === "bash"
    ? "commands"
    : tool.tool.kind === "edit" || tool.tool.kind === "write"
      ? "edits"
      : tool.tool.kind === "read" || tool.tool.kind === "grep" || tool.tool.kind === "glob"
        ? "reads"
        : "others";

/**
 * 활동 레인 → 요약
 * @param tools - 턴의 도구 (id → 도구)
 */
export const summarizeLane = (entries: readonly RenderItem[], tools: ChatTurn["tools"]): LaneSummary => {
  const laneTools = entries
    .flatMap((entry) => (entry.kind === "reads" ? entry.ids : entry.item.kind === "tool" ? [entry.item.id] : []))
    .flatMap((id) => (tools[id] ? [tools[id]] : []));
  const count = (category: Category): number => laneTools.filter((tool) => categoryOf(tool) === category).length;
  return {
    total: laneTools.length,
    commands: count("commands"),
    edits: count("edits"),
    reads: count("reads"),
    others: count("others"),
    thinking: entries.filter((entry) => entry.kind === "item" && entry.item.kind === "block").length,
    failed: laneTools.filter(toolFailed),
    // 중단으로 끝나 결과가 없는 도구("중단됨")는 진행 중이 아님 (목업 05-09)
    running: laneTools.filter((tool) => tool.result === null && !tool.declined),
  };
};

// 요약 한 줄 글자: "도구 7개 · 명령 2 · 편집 1 · 조회 4 · 생각 2"
export const laneSummaryLabel = (summary: LaneSummary): string =>
  [
    `도구 ${summary.total}개`,
    ...(
      [
        ["명령", summary.commands],
        ["편집", summary.edits],
        ["조회", summary.reads],
        ["기타", summary.others],
        ["생각", summary.thinking],
      ] as const
    ).flatMap(([label, value]) => (value > 0 ? [`${label} ${value}`] : [])),
  ].join(" · ");

/**
 * 지금 하는 일 한 줄 (간결히 보기 그룹 이름): 승인 대기 > 생각 중 > 가장 최근에 시작한 진행 중 도구, 쉬고 있으면 null
 * @param running - 레인의 진행 중 도구 (시작 순)
 * @param thinking - 레인의 thinking이 지금 스트리밍 중
 */
export const laneActivityLabel = (
  running: readonly ChatTool[],
  pendingIds: readonly string[],
  thinking: boolean,
  root?: string,
): string | null => {
  const pending = running.filter((tool) => pendingIds.includes(tool.toolUseId)).at(-1);
  const current = pending ?? (thinking ? undefined : running.at(-1));
  const others = running.length - (current ? 1 : 0);
  const rest = others > 0 ? ` 외 ${others}개` : "";
  const describe = (tool: ChatTool): string => {
    const { verb, target } = describeTool(tool.tool, root);
    return target ? `${verb} ${target}` : verb;
  };
  return pending
    ? `승인 대기 · ${describe(pending)}${rest}`
    : thinking
      ? `생각 중${rest}`
      : current
        ? `${describe(current)}${rest}`
        : null;
};

// 병렬 서브에이전트 묶음 (목업 14-16): 이웃한 서브에이전트 카드 2개 이상이면 첫 카드 위에 "N개 병렬 실행 · M개 완료"
export type SubagentRun = { readonly total: number; readonly done: number };

const isTaskEntry = (entry: RenderItem, tools: ChatTurn["tools"]): boolean =>
  entry.kind === "item" && entry.item.kind === "tool" && tools[entry.item.id]?.tool.kind === "task";

/**
 * 레인 항목 중 서브에이전트가 이어지는 구간 → 시작 위치별 개수·완료 수
 */
export const subagentRunsOf = (
  entries: readonly RenderItem[],
  tools: ChatTurn["tools"],
): ReadonlyMap<number, SubagentRun> => {
  const runs = entries.reduce<{ start: number; ids: string[] }[]>((acc, entry, index) => {
    const id = entry.kind === "item" ? entry.item.id : null;
    const last = acc.at(-1);
    const contiguous = last && last.start + last.ids.length === index;
    isTaskEntry(entry, tools) && id && (contiguous && last ? last.ids.push(id) : acc.push({ start: index, ids: [id] }));
    return acc;
  }, []);
  return new Map(
    runs
      .filter((run) => run.ids.length >= 2)
      .map((run) => [
        run.start,
        { total: run.ids.length, done: run.ids.filter((id) => tools[id]?.result !== null).length },
      ]),
  );
};

/**
 * 입력창 진행 줄: 최상위 서브에이전트가 2개 이상 돌면 하나의 설명 대신 전체 진행 (목업 14-16 "3개 중 1개 완료")
 * @returns 해당 없으면 null
 */
export const parallelSubagentProgress = (tools: ChatTurn["tools"]): string | null => {
  const tasks = Object.values(tools).filter((entry) => entry.tool.kind === "task" && entry.parentToolUseId === null);
  const done = tasks.filter((entry) => entry.result !== null).length;
  return tasks.length >= 2 && done < tasks.length ? `서브에이전트 실행 중 · ${tasks.length}개 중 ${done}개 완료` : null;
};

/**
 * 서브에이전트 자식 도구 중 보일 것 (목업 05-06): 실행 중엔 최근 limit개, 끝나면 접음, 펼치면 전부
 * @returns shown - 보일 자식, hidden - 접힌 수
 */
export const subagentChildrenView = <T,>(
  children: readonly T[],
  expanded: boolean,
  done: boolean,
  limit: number,
): { readonly shown: readonly T[]; readonly hidden: number } => {
  const shown = expanded ? children : done ? [] : children.slice(-limit);
  return { shown, hidden: children.length - shown.length };
};

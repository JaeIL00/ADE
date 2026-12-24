import type { AgentEvent } from "#shared/domain/agent.mts";
import type { ProjectPath, ToolUseId } from "#shared/domain/brand.mts";
import { isPlanPath } from "#shared/domain/plan-file.mts";
import type { ToolCall } from "#shared/domain/tool.mts";

// Claude 파일 변경 추적: 실행 중인 편집 도구의 경로, 이번 턴에 검토 패널을 이미 열었는지
export type ChangeTracker = {
  readonly editing: Readonly<Record<ToolUseId, ProjectPath>>;
  readonly openedThisTurn: boolean;
};

export const initialTracker: ChangeTracker = { editing: {}, openedThisTurn: false };

/**
 * 편집·작성 도구가 바꾸는 프로젝트 안 경로 (프로젝트 밖이면 null)
 * @param root - 프로젝트 루트 절대 경로
 */
export const changedPathOf = (tool: ToolCall, root: string): ProjectPath | null =>
  (tool.kind === "edit" || tool.kind === "write") && tool.path.startsWith(`${root}/`)
    ? (tool.path.slice(root.length + 1) as ProjectPath)
    : null;

/**
 * 이 경로를 Claude가 바꿨는지 (가장 최근 턴의 편집·작성 도구 기준) — 외부 변경 충돌의 원인을 밝힐 때
 * @param tools - 최근 턴의 도구들
 */
export const changedByClaude = (
  tools: readonly { readonly tool: ToolCall }[],
  root: string,
  path: ProjectPath,
): boolean => tools.some((entry) => changedPathOf(entry.tool, root) === path);

// open: 검토 패널에 띄울 diff, plan: 편집기에 열 계획 파일 (계획 모드)
type Step = { readonly tracker: ChangeTracker; readonly open: ProjectPath | null; readonly plan: ProjectPath | null };
type EventOf<T extends AgentEvent["type"]> = Extract<AgentEvent, { readonly type: T }>;

// 편집 도구 시작: 경로를 기억
const startEdit = (tracker: ChangeTracker, event: EventOf<"tool.start">, root: string): Step => {
  const path = changedPathOf(event.tool, root);
  return {
    tracker: path ? { ...tracker, editing: { ...tracker.editing, [event.toolUseId]: path } } : tracker,
    open: null,
    plan: null,
  };
};

// 편집 도구 끝: 성공했고 이번 턴 첫 변경이면 연다. 계획 파일은 diff가 아니라 파일 자체를 매번 (턴 첫 변경으로 치지 않음)
const finishEdit = (tracker: ChangeTracker, event: EventOf<"tool.result">): Step => {
  const path = tracker.editing[event.toolUseId];
  const done = path && !event.result.isError ? path : null;
  const plan = done && isPlanPath(done) ? done : null;
  const open = done && !plan && !tracker.openedThisTurn ? done : null;
  const editing = Object.fromEntries(
    Object.entries(tracker.editing).filter(([id]) => id !== event.toolUseId),
  ) as ChangeTracker["editing"];
  return path
    ? { tracker: { editing, openedThisTurn: tracker.openedThisTurn || open !== null }, open, plan }
    : { tracker, open: null, plan: null };
};

/**
 * 에이전트 이벤트 → 다음 추적 상태와 이번에 열 diff 경로 (턴마다 첫 성공 변경 한 번만)
 * @returns open: 검토 패널에 띄울 경로, plan: 열 계획 파일, 없으면 null
 */
export const trackChange = (tracker: ChangeTracker, event: AgentEvent, root: string): Step =>
  event.type === "turn.start"
    ? { tracker: initialTracker, open: null, plan: null }
    : event.type === "tool.start"
      ? startEdit(tracker, event, root)
      : event.type === "tool.result"
        ? finishEdit(tracker, event)
        : { tracker, open: null, plan: null };

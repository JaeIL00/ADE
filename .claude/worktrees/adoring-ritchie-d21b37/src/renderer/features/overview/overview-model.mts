import type { ProjectPath } from "#shared/domain/brand.mts";
import { isHtmlPath, projectPathOf } from "#shared/domain/html-preview.mts";
import type { TodoItem } from "#shared/domain/tool.mts";
import type { ChatTurn } from "../../stores/chat.mts";

// 진행 상황 요약: 완료/전체, 지금 하는 일
export type TodoProgress = {
  readonly done: number;
  readonly total: number;
  readonly percent: number;
  readonly current: string | null;
};

export const todoProgress = (todos: readonly TodoItem[]): TodoProgress => {
  const done = todos.filter((todo) => todo.status === "completed").length;
  const current = todos.find((todo) => todo.status === "in_progress");
  return {
    done,
    total: todos.length,
    percent: todos.length > 0 ? Math.round((done / todos.length) * 100) : 0,
    current: current ? (current.activeForm ?? current.content) : null,
  };
};

// 대화가 만든 결과물: Write로 만든 파일 · Edit로 고친 파일
export type Output = {
  // 도구가 받은 경로 (절대 경로가 보통)
  readonly target: string;
  // 프로젝트 안이면 기준 경로 (에디터로 열 수 있음), 밖이면 null
  readonly path: ProjectPath | null;
  readonly name: string;
  readonly dir: string;
  readonly kind: "created" | "edited";
  readonly html: boolean;
};

type Change = { readonly target: string; readonly created: boolean };

// 끝난 턴은 객체 참조가 유지되므로 턴별로 기억 (스트리밍 중 매 조각마다 지난 턴을 다시 훑지 않게)
const changeCache = new WeakMap<ChatTurn, readonly Change[]>();

const changesOf = (turn: ChatTurn): readonly Change[] => {
  const cached = changeCache.get(turn);
  const changes =
    cached ??
    turn.items.flatMap((item): readonly Change[] => {
      const entry = item.kind === "tool" ? turn.tools[item.id] : undefined;
      const tool = entry?.tool;
      const ok = entry?.result !== null && entry?.result !== undefined && !entry.result.isError;
      return ok && entry.parentToolUseId === null && (tool?.kind === "write" || tool?.kind === "edit")
        ? [{ target: tool.path, created: tool.kind === "write" }]
        : [];
    });
  cached ?? changeCache.set(turn, changes);
  return changes;
};

/**
 * 성공한 작성·편집 도구 → 결과물 (최근 것이 위, 경로당 하나)
 * 한 번이라도 Write로 쓴 파일은 "만듦" (뒤에 고쳐도 만든 파일)
 * @param root - 프로젝트 루트 (안쪽 경로는 상대로 보여줌)
 */
export const outputsOf = (turns: readonly ChatTurn[], root: string): readonly Output[] => {
  const changes = turns.flatMap(changesOf);
  const created = new Set(changes.filter((change) => change.created).map((change) => change.target));
  // 뒤에서부터 처음 본 경로만 (마지막으로 건드린 순서)
  const latest = changes
    .toReversed()
    .filter((change, index, all) => all.findIndex((other) => other.target === change.target) === index);
  return latest.map(({ target }): Output => {
    const path = projectPathOf(target, root);
    const shown = path ?? target;
    const slash = shown.lastIndexOf("/");
    return {
      target,
      path,
      name: shown.slice(slash + 1),
      dir: slash > 0 ? shown.slice(0, slash) : "",
      kind: created.has(target) ? "created" : "edited",
      html: isHtmlPath(target),
    };
  });
};

// HTML 결과물을 먼저, 그다음 만든 파일, 고친 파일 (각 묶음 안은 최근 순)
export const sortOutputs = (outputs: readonly Output[]): readonly Output[] => {
  const rank = (output: Output): number => (output.html ? 0 : output.kind === "created" ? 1 : 2);
  return outputs.toSorted((a, b) => rank(a) - rank(b));
};

// 응답 대기: 사용자가 지금 답해야 하는 질문·승인 수
export const attentionOf = (
  questions: readonly { readonly status: string }[],
  approvals: readonly { readonly status: string }[],
): { readonly questions: number; readonly approvals: number } => ({
  questions: questions.filter((question) => question.status === "pending").length,
  approvals: approvals.filter((approval) => approval.status === "pending").length,
});

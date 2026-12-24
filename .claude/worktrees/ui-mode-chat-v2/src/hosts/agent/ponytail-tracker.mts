import { relative } from "node:path";
import type { AgentEvent } from "#shared/domain/agent.mts";
import type { ToolCall } from "#shared/domain/tool.mts";
import {
  GREP_DEFS,
  addedLines,
  callsIn,
  defsIn,
  duplicateOf,
  hits,
  isSource,
  parseDefs,
} from "#shared/vendor/ponytail/metrics.mts";

type Change = { readonly file: string; readonly before: string; readonly after: string };

type TrackerDeps = {
  // 작업 폴더에서 git 실행 → 표준 출력 (실패·제한 시간 초과면 null)
  readonly git: (args: readonly string[]) => Promise<string | null>;
  // Write 전 파일 내용 (새 파일이면 실패)
  readonly read: (path: string) => Promise<string>;
  readonly emit: (event: AgentEvent) => void;
};

// 턴마다 호출자를 찾을 삭제 정의 수 상한 (기획 6.4)
const MAX_REMOVED = 20;

const union = (a: readonly string[], b: readonly string[]): readonly string[] => [...new Set([...a, ...b])];

/**
 * ponytail 재사용·새 정의·중복 의심·열린 호출자 (PT-17·18, band/register.tsx의 tool.call·turn.complete를 옮김)
 * 세션 시작 때 git grep으로 기존 정의 색인, Git 저장소가 아니거나 색인에 실패하면 이 세션은 세지 않음
 * @param cwd - 세션 작업 폴더 (도구 경로를 이 기준으로)
 */
export const createPonytailTracker = (cwd: string, deps: TrackerDeps) => {
  const state = {
    known: null as Map<string, string> | null,
    reused: [] as readonly string[],
    created: [] as readonly string[],
    dupes: [] as readonly { readonly name: string; readonly like: string }[],
    removed: [] as readonly string[],
    openCallers: [] as readonly string[],
    pending: new Map<string, Promise<Change>>(),
  };
  // 색인 → 편집 반영 → 호출자 검색을 차례로 (Write의 이전 글을 읽는 동안 턴이 끝나도 순서 유지)
  const queue: { tail: Promise<void> } = {
    tail: deps
      .git(["grep", "--untracked", "-nE", GREP_DEFS])
      .then((stdout) => void (state.known = stdout === null ? null : parseDefs(stdout))),
  };
  const serial = (task: () => Promise<void>): Promise<void> => (queue.tail = queue.tail.then(task, task));

  const report = (): void =>
    deps.emit({
      type: "ponytail.metrics",
      reused: state.reused.length,
      created: state.created.length,
      dupes: state.dupes,
      openCallers: state.openCallers,
    });

  // 성공한 편집 하나 반영 (원본 tool.call의 Edit·Write 처리)
  const apply = (known: Map<string, string>, change: Change): void => {
    const file = relative(cwd, change.file);
    const source = isSource(file);
    const oldDefs = defsIn(file, change.before);
    const newDefs = defsIn(file, change.after);
    const created = source ? newDefs.filter((name) => !oldDefs.includes(name)) : [];
    const reused = source ? callsIn(addedLines(change.before, change.after), known, newDefs) : [];
    const dupes = created.flatMap((name) => {
      const like = duplicateOf(name, file, known);
      return like && !state.dupes.some((dupe) => dupe.name === name) ? [{ name, like }] : [];
    });
    state.reused = union(state.reused, reused);
    state.created = union(state.created, created);
    state.dupes = [...state.dupes, ...dupes];
    state.removed = union(
      state.removed,
      oldDefs.filter((name) => !newDefs.includes(name)),
    );
  };

  // 삭제·이름 바뀐 정의가 다시 정의되지 않았는데 호출이 남은 곳 (원본 turn.complete)
  // shortcut: 이름 일치 git grep이라 다른 모듈의 같은 이름 호출도 셈 (원본과 같음)
  const callersOf = async (name: string): Promise<readonly string[]> => {
    const rows = hits((await deps.git(["grep", "--untracked", "-nw", "-e", name])) ?? "");
    const call = new RegExp(`(?<![\\w$])${name.replace(/\$/g, "\\$")}\\s*\\(`);
    return rows.some((row) => defsIn(row.file, row.text.trimStart()).includes(name))
      ? []
      : rows.filter((row) => call.test(row.text)).map((row) => `${row.file}:${row.line}`);
  };

  return {
    toolStart: (toolUseId: string, tool: ToolCall): void => {
      tool.kind === "edit" &&
        state.pending.set(
          toolUseId,
          Promise.resolve({ file: tool.path, before: tool.oldString, after: tool.newString }),
        );
      // Write는 실행 전 내용이 이전 글 (못 읽으면 새 파일)
      tool.kind === "write" &&
        state.pending.set(
          toolUseId,
          deps
            .read(tool.path)
            .catch(() => "")
            .then((before) => ({ file: tool.path, before, after: tool.content })),
        );
    },
    toolResult: (toolUseId: string, isError: boolean): Promise<void> => {
      const change = state.pending.get(toolUseId);
      state.pending.delete(toolUseId);
      return serial(async () => {
        const known = state.known;
        const applied = change && !isError && known ? (apply(known, await change), true) : false;
        applied && report();
      });
    },
    turnEnd: (): Promise<void> =>
      serial(async () => {
        const names = state.known ? state.removed.slice(0, MAX_REMOVED) : [];
        const found = await Promise.all(names.map(async (name) => ({ name, refs: await callersOf(name) })));
        const open = found.filter((item) => item.refs.length > 0);
        state.removed = open.map((item) => item.name);
        state.openCallers = open.flatMap((item) => item.refs);
        state.known && report();
      }),
  };
};

export type PonytailTracker = ReturnType<typeof createPonytailTracker>;

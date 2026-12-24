import { type WorkspaceScope, createScoped } from "../../stores/scope.mts";
import type { ChatTurn } from "../../stores/chat.mts";
import { configFileName } from "./ts-model.mts";

// 원인으로 볼 최근 도구 결과 (설정 변경 감지 대기 1초 + 파일 감시 지연에 여유)
export const CAUSE_WINDOW_MS = 15_000;

// 대화에 남긴 자동 재시작 (목업 15-08): 원인으로 보이는 Claude 도구 카드 아래 한 줄
export type TsAutoRestart = {
  readonly file: string | undefined;
  readonly before: number;
  readonly startedAt: number;
  // 끝남: 걸린 시간 · 새 진단 오류 수 (새 진단이 제때 다 오지 않으면 둘 다 null — 수를 지어내지 않음)
  readonly done: { readonly ms: number | null; readonly after: number | null } | null;
};

/**
 * 자동 재시작의 원인 도구: 마지막 턴의 가장 최근 최상위 도구 중 실행 중이거나 방금 끝난 것
 * @param resultAt - 도구 id → 결과 도착 시각
 * @returns Claude 작업과 무관하면(사용자가 직접 고친 경우 등) null — 대화에 남기지 않음
 */
export const autoRestartCauseOf = (
  turns: readonly ChatTurn[],
  resultAt: Readonly<Record<string, number>>,
  now: number,
): string | null => {
  const turn = turns.at(-1);
  const tool = turn
    ? [...turn.items]
        .reverse()
        .map((item) => (item.kind === "tool" ? turn.tools[item.id] : undefined))
        .find((candidate) => candidate !== undefined && candidate.parentToolUseId === null)
    : undefined;
  const running = tool !== undefined && tool.result === null && turn?.end === null;
  const recent = tool !== undefined && now - (resultAt[tool.toolUseId] ?? Number.NEGATIVE_INFINITY) <= CAUSE_WINDOW_MS;
  return tool && (running || recent) ? tool.toolUseId : null;
};

// 한 줄 문구: 진행 중엔 이유, 끝나면 걸린 시간과 전후 오류 수 (직접 재시작 알림과 같은 문법)
export const autoRestartText = (entry: TsAutoRestart): string => {
  const reason = `TS 서버 자동 재시작 · ${configFileName(entry.file)} 변경`;
  const done = entry.done;
  const counts =
    done?.after === null || done?.after === undefined || (entry.before === 0 && done.after === 0)
      ? null
      : `오류 ${entry.before} → ${done.after}`;
  return done === null || done.ms === null
    ? reason
    : ["TS 서버 자동 재시작", `${(done.ms / 1000).toFixed(1)}초`, counts].filter(Boolean).join(" · ");
};

// 도구 id → 자동 재시작 (프로젝트를 나가면 비움)
export const useTsAutoRestartStore = createScoped<{ readonly entries: Readonly<Record<string, TsAutoRestart>> }>(
  () => ({
    entries: {},
  }),
);

// 기록 하나 바꾸기 (같은 시작의 기록일 때만 — 비운 뒤 늦게 끝난 재시작이 되살아나지 않게)
export const updateAutoRestart = (
  toolUseId: string,
  startedAt: number,
  update: (entry: TsAutoRestart) => TsAutoRestart,
  scope: WorkspaceScope,
): void =>
  useTsAutoRestartStore.of(scope).setState((state) => {
    const entry = state.entries[toolUseId];
    return entry && entry.startedAt === startedAt
      ? { entries: { ...state.entries, [toolUseId]: update(entry) } }
      : state;
  });

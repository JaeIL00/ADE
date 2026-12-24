import { useEffect } from "react";
import { createScoped } from "../../stores/scope.mts";
import { projectPathOf } from "#shared/domain/html-preview.mts";
import { useNow } from "../../lib/use-now.mts";
import { useTsPrefs } from "../../stores/ts-prefs.mts";
import type { TsStatus } from "#shared/domain/diagnostics.mts";
import { isTscCommand, tscErrorCount } from "#shared/domain/tsc-output.mts";
import { type ChatTurn, useChatStore } from "../../stores/chat.mts";
import { type DiagnosticsState, countDiagnostics, useDiagnosticsStore } from "../../stores/diagnostics.mts";

// 낡은 진단 (TS-06): Claude가 돌린 tsc보다 에디터가 오류를 더 많이 보임 — "사라져야 할 빨간 줄"
// (에디터가 더 적은 건 정상: tsserver는 연 파일만 진단하고 tsc는 프로젝트 전체를 봄)
export type TscMismatch = { readonly toolUseId: string; readonly tsc: number; readonly editor: number };

/**
 * 가장 최근 tsc 결과와 지금 에디터 진단 비교
 * @param dismissed - 사용자가 닫은 tsc 실행들 (같은 결과로 다시 띄우지 않음)
 * @returns 불일치가 아니면 null (TS 서버가 준비되지 않았으면 비교하지 않음)
 */
export const tscMismatchOf = (
  turns: readonly ChatTurn[],
  files: DiagnosticsState["files"],
  status: TsStatus,
  dismissed: ReadonlySet<string>,
): TscMismatch | null => {
  const latest = [...turns]
    .reverse()
    .flatMap((turn) =>
      [...turn.items].reverse().flatMap((item) => {
        const tool = item.kind === "tool" ? turn.tools[item.id] : undefined;
        return tool?.tool.kind === "bash" && tool.result && isTscCommand(tool.tool.command)
          ? [{ toolUseId: tool.toolUseId, tsc: tscErrorCount(tool.result.text, tool.result.isError) }]
          : [];
      }),
    )
    .at(0);
  const editor = countDiagnostics(files).errors;
  return status.state === "ready" &&
    latest &&
    latest.tsc !== null &&
    latest.tsc < editor &&
    !dismissed.has(latest.toolUseId)
    ? { toolUseId: latest.toolUseId, tsc: latest.tsc, editor }
    : null;
};

// 닫은 불일치 (그 tsc 실행에 대해서만, 새로 돌리면 다시 판단)
export const useStaleDismissStore = createScoped<{
  readonly dismissed: ReadonlySet<string>;
  readonly dismiss: (key: string) => void;
}>()((set) => ({
  dismissed: new Set(),
  dismiss: (key) => set((state) => ({ dismissed: new Set([...state.dismissed, key]) })),
}));

// 지금 불일치 (에디터 배너·문제 패널 배너·Bash 카드 줄이 같은 판단을 씀)
export const useTscMismatch = (): TscMismatch | null => {
  const turns = useChatStore((state) => state.turns);
  const files = useDiagnosticsStore((state) => state.files);
  const status = useDiagnosticsStore((state) => state.status);
  const dismissed = useStaleDismissStore((state) => state.dismissed);
  // 설정 › TypeScript에서 낡은 진단 감지나 tsc 결과 비교를 끄면 보지 않음
  const enabled = useTsPrefs((state) => state.staleWarning && state.compareTsc);
  return enabled ? tscMismatchOf(turns, files, status, dismissed) : null;
};

// Claude가 고친 뒤 이만큼 지나도 그 파일 진단이 그대로면 낡았을 수 있음 (PRD TS-06 기본 30초, 설정 › TypeScript 대기 시간). e2e는 3초
export const staleAfterMsOf = (seconds: number): number => (import.meta.env.MODE === "e2e" ? 3_000 : seconds * 1_000);
export const useStaleAfterMs = (): number => staleAfterMsOf(useTsPrefs((state) => state.staleSeconds));

export type TimeoutStale = { readonly key: string; readonly paths: readonly string[] };

/**
 * Claude 수정 뒤 진단이 갱신되지 않은 파일 (지금 진단을 보이는 파일만 — 보이는 빨간 줄이 낡았을 수 있는 경우)
 * @param edits - 파일 → Claude가 마지막으로 고친 시각, updatedAt - 파일 → 마지막 진단 시각
 * @returns 없으면 null. key는 닫기 기억용 (가장 최근 수정 시각)
 */
export const timeoutStaleOf = (
  edits: Readonly<Record<string, number>>,
  updatedAt: Readonly<Record<string, number>>,
  files: DiagnosticsState["files"],
  status: TsStatus,
  now: number,
  afterMs: number,
): TimeoutStale | null => {
  const paths = Object.entries(edits)
    .filter(
      ([path, editedAt]) => files[path] !== undefined && now - editedAt >= afterMs && (updatedAt[path] ?? 0) < editedAt,
    )
    .map(([path]) => path)
    .sort();
  const latest = Math.max(0, ...paths.map((path) => edits[path] ?? 0));
  return status.state === "ready" && paths.length > 0 ? { key: `timeout:${latest}`, paths } : null;
};

// Claude가 고친 파일과 시각 (도구 결과가 도착한 순간)
export const useClaudeEditStore = createScoped<{
  readonly edits: Readonly<Record<string, number>>;
  readonly seen: ReadonlySet<string>;
  readonly record: (toolUseId: string, path: string, at: number) => void;
}>()((set) => ({
  edits: {},
  seen: new Set(),
  record: (toolUseId, path, at) =>
    set((state) =>
      state.seen.has(toolUseId)
        ? state
        : { edits: { ...state.edits, [path]: at }, seen: new Set([...state.seen, toolUseId]) },
    ),
}));

// 마지막 턴에서 성공한 편집·작성 도구를 기록 (작업 공간에 한 번 붙임)
export const useClaudeEditClock = (root: string): void => {
  const chatApi = useChatStore.useApi();
  const claudeEditApi = useClaudeEditStore.useApi();
  useEffect(
    () =>
      chatApi.subscribe((state) => {
        const turn = state.turns.at(-1);
        Object.values(turn?.tools ?? {}).forEach((tool) => {
          const path =
            (tool.tool.kind === "edit" || tool.tool.kind === "write") && tool.result && !tool.result.isError
              ? projectPathOf(tool.tool.path, root)
              : null;
          path && claudeEditApi.getState().record(tool.toolUseId, path, Date.now());
        });
      }),
    [root, chatApi, claudeEditApi],
  );
};

// 낡은 진단의 이유: tsc 결과와 다름 > Claude 수정 뒤 갱신 없음
export type StaleDiagnostics = ({ readonly kind: "tsc" } & TscMismatch) | ({ readonly kind: "timeout" } & TimeoutStale);

// 배너·상태 바가 같은 판단을 씀 (닫은 이유는 빼고)
export const useStaleDiagnostics = (): StaleDiagnostics | null => {
  const mismatch = useTscMismatch();
  const now = useNow(1_000);
  const edits = useClaudeEditStore((state) => state.edits);
  const updatedAt = useDiagnosticsStore((state) => state.updatedAt);
  const files = useDiagnosticsStore((state) => state.files);
  const status = useDiagnosticsStore((state) => state.status);
  const dismissed = useStaleDismissStore((state) => state.dismissed);
  const afterMs = useStaleAfterMs();
  const enabled = useTsPrefs((state) => state.staleWarning);
  const timeout = timeoutStaleOf(edits, updatedAt, files, status, now, afterMs);
  return !enabled
    ? null
    : mismatch
      ? { kind: "tsc", ...mismatch }
      : timeout && !dismissed.has(timeout.key)
        ? { kind: "timeout", ...timeout }
        : null;
};

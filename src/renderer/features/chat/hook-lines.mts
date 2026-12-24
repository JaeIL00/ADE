import type { ToolHook } from "../../stores/chat.mts";

// 이만큼 걸리면 느린 훅 (목업 14-10: 1초 이상이면 경고 — 도구마다 기다리게 되는 시간)
export const SLOW_HOOK_MS = 1_000;

// 이보다 짧으면 통과 줄에 시간을 쓰지 않음
const SHOWN_FROM_MS = 100;

// 걸린 시간 글자 ("0.4초", "2.3초")
export const hookDurationText = (ms: number): string => `${(ms / 1000).toFixed(1)}초`;

export const isSlowHook = (hook: ToolHook): boolean =>
  hook.outcome === "success" && typeof hook.durationMs === "number" && hook.durationMs >= SLOW_HOOK_MS;

/**
 * 통과한 훅 묶음 한 줄 (느린 훅은 따로 경고 줄): "hook 통과 · 이름 · 0.4초" / "hook 2개 통과 · 0.6초"
 * @returns 통과한 빠른 훅이 없으면 null. 걸린 시간은 모두 알 때만 (합 — 도구에 더해진 시간)
 */
export const passedHooksText = (hooks: readonly ToolHook[]): string | null => {
  const fast = hooks.filter((hook) => hook.outcome === "success" && !isSlowHook(hook));
  const times = fast.map((hook) => hook.durationMs);
  const total = times.every((ms) => typeof ms === "number")
    ? times.reduce<number>((sum, ms) => sum + (ms ?? 0), 0)
    : null;
  const head = fast.length === 1 ? `hook 통과 · ${fast[0]?.name ?? ""}` : `hook ${fast.length}개 통과`;
  // 0.1초 미만은 시간을 쓰지 않음 ("0.0초"는 소음)
  return fast.length === 0
    ? null
    : total === null || total < SHOWN_FROM_MS
      ? head
      : `${head} · ${hookDurationText(total)}`;
};

// 입력창 위 실행 중 hook 줄: 이만큼 돌아야 보임 (짧은 hook이 0.5초마다 나타났다 사라지며 대화 높이를 흔들던 문제 — UX 피드백)
// 끝난 hook은 도구 카드의 hook 줄에 남으므로 짧은 것은 진행 표시가 필요 없음
export const HOOK_LINE_DELAY_MS = 2_000;
// 한 번 보인 줄은 hook이 끝나도 이만큼은 둠 (읽기 전에 사라지지 않게)
export const HOOK_LINE_HOLD_MS = 800;

// 실행 중 hook과 처음 본 시각
export type RunningHook = { readonly name: string; readonly since: number };

export type HookLineState = {
  readonly running: Readonly<Record<string, RunningHook>>;
  // 지금 보이는 줄과 처음 보인 시각
  readonly shown: { readonly text: string; readonly since: number } | null;
};

export const HOOK_LINE_IDLE: HookLineState = { running: {}, shown: null };

/**
 * 오래 도는 hook 줄 글자: 여럿이면 개수만 (이름을 늘어놓으면 줄 너비가 흔들림)
 * @returns 임계를 넘긴 hook이 없으면 null
 */
export const runningHooksText = (running: HookLineState["running"], now: number): string | null => {
  const slow = Object.values(running).filter((hook) => now - hook.since >= HOOK_LINE_DELAY_MS);
  return slow.length === 0
    ? null
    : slow.length === 1
      ? `hook 실행 중 · ${slow[0]?.name ?? ""}`
      : `hook ${slow.length}개 실행 중`;
};

const sameLine = (a: HookLineState, b: HookLineState): boolean =>
  a.shown?.text === b.shown?.text &&
  a.shown?.since === b.shown?.since &&
  Object.keys(a.running).length === Object.keys(b.running).length &&
  Object.keys(a.running).every((id) => b.running[id]?.since === a.running[id]?.since);

/**
 * 실행 중 목록·시각으로 다음 줄 상태
 * @param hooks - 실행 중 hook (id → 이름)
 * @returns 바뀐 것이 없으면 state 그대로 (다시 그리지 않게)
 */
export const stepHookLine = (
  state: HookLineState,
  hooks: Readonly<Record<string, string>>,
  now: number,
): HookLineState => {
  const running = Object.fromEntries(
    Object.entries(hooks).map(([id, name]) => [id, state.running[id] ?? { name, since: now }]),
  );
  const text = runningHooksText(running, now);
  const shown =
    text !== null
      ? { text, since: state.shown?.since ?? now }
      : state.shown && now - state.shown.since < HOOK_LINE_HOLD_MS
        ? state.shown
        : null;
  const next = { running, shown };
  return sameLine(state, next) ? state : next;
};

/**
 * 줄 상태가 다음에 바뀔 수 있는 때까지 남은 ms (임계를 넘기는 hook · 유지 끝)
 * @returns 기다릴 일이 없으면 null
 */
export const nextHookLineChangeIn = (state: HookLineState, now: number): number | null => {
  const waits = [
    ...Object.values(state.running).map((hook) => hook.since + HOOK_LINE_DELAY_MS - now),
    ...(state.shown ? [state.shown.since + HOOK_LINE_HOLD_MS - now] : []),
  ].filter((ms) => ms > 0);
  return waits.length === 0 ? null : Math.min(...waits);
};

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

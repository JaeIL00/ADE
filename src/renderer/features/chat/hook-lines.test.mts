import { describe, expect, it } from "vitest";
import type { ToolHook } from "../../stores/chat.mts";
import {
  HOOK_LINE_DELAY_MS,
  HOOK_LINE_HOLD_MS,
  HOOK_LINE_IDLE,
  type HookLineState,
  hookDurationText,
  isSlowHook,
  nextHookLineChangeIn,
  passedHooksText,
  stepHookLine,
} from "./hook-lines.mts";

const hook = (name: string, durationMs?: number, outcome: ToolHook["outcome"] = "success"): ToolHook => ({
  name,
  outcome,
  detail: null,
  ...(durationMs === undefined ? {} : { durationMs }),
});

describe("훅 줄 (목업 14-10)", () => {
  it("1초 이상 걸린 통과 훅만 느림", () => {
    expect(isSlowHook(hook("a", 1_000))).toBe(true);
    expect(isSlowHook(hook("a", 999))).toBe(false);
    expect(isSlowHook(hook("a"))).toBe(false);
    expect(isSlowHook(hook("a", 5_000, "blocked"))).toBe(false);
    expect(hookDurationText(2_340)).toBe("2.3초");
  });

  it("빠른 통과 훅 묶음: 하나면 이름, 여럿이면 개수, 시간을 다 알면 합", () => {
    expect(passedHooksText([hook("PreToolUse:Bash", 400)])).toBe("hook 통과 · PreToolUse:Bash · 0.4초");
    expect(passedHooksText([hook("a", 200), hook("b", 400), hook("slow", 2_000)])).toBe("hook 2개 통과 · 0.6초");
    expect(passedHooksText([hook("a"), hook("b", 400)])).toBe("hook 2개 통과");
    expect(passedHooksText([hook("slow", 2_000)])).toBeNull();
    // 0.1초 미만은 시간 없이
    expect(passedHooksText([hook("a", 30)])).toBe("hook 통과 · a");
  });
});

describe("실행 중 hook 줄", () => {
  const at = (state: HookLineState, hooks: Readonly<Record<string, string>>, now: number): HookLineState =>
    stepHookLine(state, hooks, now);

  it("임계보다 짧게 끝난 hook은 보이지 않는다", () => {
    const started = at(HOOK_LINE_IDLE, { h1: "PreToolUse:Bash" }, 0);
    const done = at(started, {}, 500);
    expect([started.shown, done.shown]).toEqual([null, null]);
    expect(nextHookLineChangeIn(done, 500)).toBeNull();
  });

  it("임계를 넘기면 보이고, 끝나도 최소 시간은 유지한 뒤 사라진다", () => {
    const started = at(HOOK_LINE_IDLE, { h1: "PreToolUse:Bash" }, 0);
    expect(nextHookLineChangeIn(started, 0)).toBe(HOOK_LINE_DELAY_MS);
    const shown = at(started, { h1: "PreToolUse:Bash" }, HOOK_LINE_DELAY_MS);
    expect(shown.shown?.text).toBe("hook 실행 중 · PreToolUse:Bash");
    const ended = at(shown, {}, HOOK_LINE_DELAY_MS + 100);
    expect(ended.shown?.text).toBe("hook 실행 중 · PreToolUse:Bash");
    expect(nextHookLineChangeIn(ended, HOOK_LINE_DELAY_MS + 100)).toBe(HOOK_LINE_HOLD_MS - 100);
    expect(at(ended, {}, HOOK_LINE_DELAY_MS + HOOK_LINE_HOLD_MS).shown).toBeNull();
  });

  it("오래 도는 hook이 여럿이면 개수만", () => {
    const started = at(HOOK_LINE_IDLE, { h1: "PreToolUse:Bash", h2: "PreToolUse:Lint" }, 0);
    expect(at(started, { h1: "PreToolUse:Bash", h2: "PreToolUse:Lint" }, HOOK_LINE_DELAY_MS).shown?.text).toBe(
      "hook 2개 실행 중",
    );
  });

  it("연달아 도는 짧은 hook은 각자 처음부터 잰다", () => {
    const first = at(HOOK_LINE_IDLE, { h1: "A" }, 0);
    const second = at(at(first, {}, 400), { h2: "B" }, 600);
    expect(at(second, { h2: "B" }, HOOK_LINE_DELAY_MS).shown).toBeNull();
  });

  it("바뀐 것이 없으면 같은 상태를 돌려준다", () => {
    const started = at(HOOK_LINE_IDLE, { h1: "A" }, 0);
    expect(at(started, { h1: "A" }, 100)).toBe(started);
  });
});

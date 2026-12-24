import { describe, expect, it } from "vitest";
import type { ToolHook } from "../../stores/chat.mts";
import { hookDurationText, isSlowHook, passedHooksText } from "./hook-lines.mts";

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

import { describe, expect, it } from "vitest";
import type { AgentEvent } from "#shared/domain/agent.mts";
import type { SessionId } from "#shared/domain/brand.mts";
import { afterHostCrash, createSessionChangeGate } from "./session-change.mts";

const init = (sessionId: string): AgentEvent => ({
  type: "session.init",
  sessionId: sessionId as SessionId,
  model: "m",
  cwd: "/p",
  tools: [],
  slashCommands: [],
  mcp: [],
  cliVersion: null,
});

describe("createSessionChangeGate", () => {
  // session.init은 턴마다 오므로 그대로 반응하면 턴마다 스킬 폴더를 다시 훑음 (감사 19번)
  it("같은 세션의 다음 턴은 통과시키지 않음", () => {
    const changed = createSessionChangeGate();
    expect(changed(init("s1"))).toBe(true);
    expect(changed(init("s1"))).toBe(false);
    expect(changed(init("s1"))).toBe(false);
  });

  it("세션이 바뀌면 다시 통과 (새 대화·이어하기)", () => {
    const changed = createSessionChangeGate();
    expect(changed(init("s1"))).toBe(true);
    expect(changed(init("s2"))).toBe(true);
    expect(changed(init("s1"))).toBe(true);
  });

  it("다른 이벤트는 통과시키지 않고 기억도 바꾸지 않음", () => {
    const changed = createSessionChangeGate();
    expect(changed({ type: "models.changed" })).toBe(false);
    expect(changed(init("s1"))).toBe(true);
    expect(changed({ type: "models.changed" })).toBe(false);
    expect(changed(init("s1"))).toBe(false);
  });
});

describe("afterHostCrash", () => {
  it("죽기 전 대화를 다음 시작에서 이어감 (새 대화로 바꾸지 않음)", () => {
    expect(afterHostCrash({ started: true, resumeId: null }, "s-live")).toEqual({ started: false, resumeId: "s-live" });
    // 아직 시작 전이면 이어가려던 대화 유지
    expect(afterHostCrash({ started: false, resumeId: "s-old" }, null)).toEqual({ started: false, resumeId: "s-old" });
  });
});

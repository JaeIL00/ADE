import { beforeEach, describe, expect, it, vi } from "vitest";
import { attachChat, linkSession, newPlan, withDraft } from "#shared/domain/plan.mts";
import { readPlan, updatePlan, usePlans } from "./plans.mts";

// 앱 로컬 저장소 대역
const memory = new Map<string, string>();
vi.stubGlobal("window", {
  localStorage: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => void memory.set(key, value),
  },
});

const plan = withDraft(newPlan("검사 성능 로깅", 1), ["구현"], []);

describe("plans 저장소", () => {
  beforeEach(() => {
    memory.clear();
    usePlans.setState({ plans: {} });
  });

  it("형식에 맞지 않는 계획은 저장하지 않고 지금 계획을 그대로 둠", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(updatePlan("k", () => plan)).toBe(true);
    const saved = memory.get("k");
    expect(
      updatePlan(
        "k",
        (current) => current && { ...current, extraSkills: Array.from({ length: 30 }, (_, i) => `s${i}`) },
      ),
    ).toBe(false);
    expect(readPlan("k")).toEqual(plan);
    expect(memory.get("k")).toBe(saved);
  });

  it("저장된 계획을 읽을 때 시작 전 링크는 버림", () => {
    const linked = linkSession(attachChat(attachChat(plan, "w:1", "s1"), "w:2", "s1"), "w:2", "A");
    memory.set("k", JSON.stringify(linked));
    expect(readPlan("k")?.chats.map((c) => c.tab)).toEqual(["w:2"]);
  });
});

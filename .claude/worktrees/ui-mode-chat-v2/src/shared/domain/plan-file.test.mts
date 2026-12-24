import { describe, expect, it } from "vitest";
import { isPlanPath } from "./plan-file.mts";

describe("isPlanPath", () => {
  it("계획 폴더 안 md만", () => {
    expect(isPlanPath(".claude/plans/quiet-fox.md")).toBe(true);
    expect(isPlanPath(".claude/plans/quiet-fox-agent-a1.md")).toBe(true);
    expect(isPlanPath(".claude/plans/notes.txt")).toBe(false);
    expect(isPlanPath(".claude/settings.json")).toBe(false);
    expect(isPlanPath("docs/.claude/plans/x.md")).toBe(false);
    expect(isPlanPath("src/plan.md")).toBe(false);
  });
});

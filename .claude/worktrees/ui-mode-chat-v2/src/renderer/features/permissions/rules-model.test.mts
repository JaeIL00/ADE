import { describe, expect, it } from "vitest";
import type { RuleFile } from "#shared/domain/permission-rules.mts";
import { ruleGroupsOf, ruleIconOf } from "./rules-model.mts";

const file = (source: RuleFile["source"], allow: string[], extra: Partial<RuleFile> = {}): RuleFile => ({
  source,
  path: source === "user" ? "~/.claude/settings.json" : ".claude/settings.json",
  tracked: false,
  unreadable: false,
  rules: { allow, ask: [], deny: [] },
  ...extra,
});

describe("ruleGroupsOf (목업 14-12)", () => {
  const session = [{ toolName: "Bash", ruleContent: "npm test:*" }];

  it("허용은 이 대화 → 파일 순서, 규칙 없는 파일은 뺌", () => {
    const groups = ruleGroupsOf(
      [file("project", ["Edit(src/**)"], { tracked: true }), file("user", [])],
      session,
      "allow",
    );
    expect(groups.map((group) => [group.key, group.rules])).toEqual([
      ["session", ["Bash(npm test:*)"]],
      ["project", ["Edit(src/**)"]],
    ]);
    expect(groups[1]?.tracked).toBe(true);
  });

  it("이 대화 규칙은 허용에만, 읽지 못한 파일은 어느 종류에서나 알림", () => {
    const groups = ruleGroupsOf([file("local", [], { unreadable: true })], session, "deny");
    expect(groups.map((group) => group.key)).toEqual(["local"]);
  });
});

describe("ruleIconOf", () => {
  it("도구 이름으로 아이콘, MCP는 플러그, 모르면 권한 아이콘", () => {
    expect(ruleIconOf("Bash(npm test:*)")).toBe("terminalCommand");
    expect(ruleIconOf("mcp__github__*")).toBe("mcpServer");
    expect(ruleIconOf("Something")).toBe("permissionMode");
  });
});

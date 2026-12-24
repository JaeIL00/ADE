import { describe, expect, it } from "vitest";
import {
  alwaysScopeOf,
  countRules,
  editRules,
  ruleInputError,
  ruleLabel,
  rulesOf,
  sessionRulesOf,
} from "./permission-rules.mts";

describe("alwaysScopeOf", () => {
  it("세션 범위의 규칙 추가·모드 전환만 (다른 범위·모르는 종류는 무시)", () => {
    const updates = [
      {
        type: "addRules",
        rules: [{ toolName: "Bash", ruleContent: "npm test:*" }],
        behavior: "allow",
        destination: "session",
      },
      { type: "setMode", mode: "acceptEdits", destination: "session" },
      { type: "addRules", rules: [{ toolName: "Read" }], behavior: "allow", destination: "projectSettings" },
      { type: "addDirectories", directories: ["/tmp"], destination: "session" },
    ];
    expect(alwaysScopeOf(updates)).toEqual([
      { kind: "rule", rule: { toolName: "Bash", ruleContent: "npm test:*" } },
      { kind: "mode", mode: "acceptEdits" },
    ]);
    expect(sessionRulesOf(updates)).toEqual([{ toolName: "Bash", ruleContent: "npm test:*" }]);
    expect(alwaysScopeOf([])).toEqual([]);
  });

  it("규칙 표기", () => {
    expect(ruleLabel({ toolName: "Bash", ruleContent: "npm test:*" })).toBe("Bash(npm test:*)");
    expect(ruleLabel({ toolName: "Edit", ruleContent: null })).toBe("Edit");
  });
});

describe("settings 파일 규칙 (목업 14-12)", () => {
  const settings = {
    model: "opus",
    permissions: { allow: ["Bash(npm test:*)", "Edit(src/**)"], deny: ["Read(.env)"] },
  };

  it("종류별 규칙 (없는 종류·모양이 다른 값은 빈 목록)", () => {
    expect(rulesOf(settings)).toEqual({ allow: ["Bash(npm test:*)", "Edit(src/**)"], ask: [], deny: ["Read(.env)"] });
    expect(rulesOf({ permissions: { allow: "Bash" } })).toEqual({ allow: [], ask: [], deny: [] });
    expect(rulesOf(null)).toEqual({ allow: [], ask: [], deny: [] });
  });

  it("해제는 그 규칙만 빼고 다른 설정은 그대로, 원본은 바꾸지 않음", () => {
    const next = editRules(settings, { kind: "allow", rule: "Edit(src/**)", op: "remove" });
    expect(next).toEqual({ model: "opus", permissions: { allow: ["Bash(npm test:*)"], deny: ["Read(.env)"] } });
    expect(settings.permissions.allow).toHaveLength(2);
  });

  it("되돌리기는 끝에 다시 넣고, 이미 있으면 그대로", () => {
    expect(rulesOf(editRules({}, { kind: "ask", rule: "Bash(git push:*)", op: "add" })).ask).toEqual([
      "Bash(git push:*)",
    ]);
    expect(rulesOf(editRules(settings, { kind: "deny", rule: "Read(.env)", op: "add" })).deny).toEqual(["Read(.env)"]);
  });

  it("종류별 개수", () => {
    expect(countRules([rulesOf(settings), rulesOf({ permissions: { allow: ["WebFetch"] } })], "allow")).toBe(3);
  });
});

describe("ruleInputError (목업 14-12 규칙 추가)", () => {
  it("CLI 규칙 형식만 받음", () => {
    expect(ruleInputError("Bash(npm run lint)", [])).toBeNull();
    expect(ruleInputError(" WebFetch ", [])).toBeNull();
    expect(ruleInputError("mcp__github__*", [])).toBeNull();
    expect(ruleInputError("npm test", [])).toContain("형식으로 쓰세요");
    expect(ruleInputError("bash(ls)", [])).toContain("형식으로 쓰세요");
  });

  it("빈 값·같은 파일에 이미 있는 규칙", () => {
    expect(ruleInputError("  ", [])).toBe("규칙을 입력하세요.");
    expect(ruleInputError("Edit(src/**)", ["Edit(src/**)"])).toBe("이미 있는 규칙입니다.");
  });
});

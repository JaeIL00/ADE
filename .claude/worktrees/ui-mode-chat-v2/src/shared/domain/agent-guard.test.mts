import { describe, expect, it } from "vitest";
import { forbiddenAgentCommandOf } from "./agent-guard.mts";

describe("forbiddenAgentCommandOf (병합 준비 §4-⑧)", () => {
  it.each([
    ["gh pr merge 3 --squash", "gh pr merge 3 --squash"],
    ["env X=1 gh pr merge 3", "env X=1 gh pr merge 3"],
    ["X=1 gh pr merge", "X=1 gh pr merge"],
    ["cd x && gh pr merge", "gh pr merge"],
    ['bash -c "gh pr merge"', 'bash -c "gh pr merge"'],
    ["sudo gh pr merge 3", "sudo gh pr merge 3"],
    ["/usr/local/bin/gh pr merge", "/usr/local/bin/gh pr merge"],
    ["echo $(gh pr merge 3)", "gh pr merge 3"],
    ["gh pr review 3 --approve", "gh pr review 3 --approve"],
    ['gh pr review 3 -a -b "좋아요"', 'gh pr review 3 -a -b "좋아요"'],
    ['gh pr review -ab "좋아요"', 'gh pr review -ab "좋아요"'],
    ["tea pulls merge 3", "tea pulls merge 3"],
    ["git status; tea pr merge 3", "tea pr merge 3"],
  ])("막음: %s", (command, part) => {
    expect(forbiddenAgentCommandOf(command)).toBe(part);
  });

  it.each([
    "gh pr view 3",
    "gh pr review 3 --comment -b 'nit'",
    "gh pr review 3 --request-changes -b 'fix'",
    "gh pr create --fill",
    "gh pr checks 3",
    "tea pulls list",
    "git merge main",
    "echo gh pr merge",
  ])("허용: %s", (command) => {
    expect(forbiddenAgentCommandOf(command)).toBeNull();
  });
});

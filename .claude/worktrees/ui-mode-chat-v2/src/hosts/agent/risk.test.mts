import { describe, expect, it } from "vitest";
import { toToolCall } from "#shared/domain/tool.mts";
import { commandSegments, riskOf } from "./risk.mts";

const bash = (command: string) => riskOf(toToolCall("Bash", { command }));

describe("riskOf: Bash 명령", () => {
  it.each([
    ["rm -rf node_modules", "R3"],
    ["rm -fr dist", "R3"],
    ["rm -Rf build", "R3"],
    ["sudo rm -r /tmp/x", "R3"],
    ["rm --recursive out", "R3"],
    ["rm -f a.log", "R3"],
    ["rm a.txt", "R3"],
    ["rmdir empty", "R3"],
    ["npm run format", "R2"],
    ["ls -la", "R2"],
    ["npm test && rm -rf coverage", "R3"],
    ["cat a | rm -rf b", "R3"],
    ["echo hi; git reset --hard HEAD~1", "R3"],
    ["git reset --soft HEAD~1", "R2"],
    ["git push --force origin main", "R3"],
    ["git push -f", "R3"],
    ["git push --force-with-lease", "R3"],
    ["git push origin +main", "R3"],
    ["git push origin main", "R2"],
    ["git clean -fd", "R3"],
    ["git clean -n", "R2"],
    ["git checkout -- .", "R3"],
    ["git restore .", "R3"],
    ["git checkout feature", "R2"],
    ["git branch -D old", "R3"],
    ["git branch -d merged", "R2"],
    ["git stash drop", "R3"],
    ["find . -name '*.tmp' -delete", "R3"],
    ["find . -name '*.tmp'", "R2"],
    ["chmod -R 777 .", "R3"],
    ["dd if=/dev/zero of=disk.img", "R3"],
    ["(cd sub && rm -rf out)", "R3"],
    ["grep -r rm src", "R2"],
    // 실제 명령을 감추는 앞부분 (환경 변수·래퍼·경로·셸 -c·명령 치환)
    ["bash -c 'rm -rf ~/x'", "R3"],
    ['sh -lc "cd a && rm -rf b"', "R3"],
    ["FOO=1 rm -rf x", "R3"],
    ["env rm -rf x", "R3"],
    ["/bin/rm -rf x", "R3"],
    ["\\rm -rf x", "R3"],
    ["command rm -rf x", "R3"],
    ["nohup rm -rf x", "R3"],
    ["time rm -rf x", "R3"],
    ["sudo -u me rm -rf x", "R3"],
    ["echo $(rm -rf x)", "R3"],
    ["echo `rm -rf x`", "R3"],
    ["ls | xargs rm -rf", "R3"],
    ["find . -name '*.o' | xargs -n 1 rm", "R3"],
    ["find . -name '*.o' -exec rm {} +", "R3"],
    ["git -C . reset --hard", "R3"],
    ["git -c core.x=1 push --force", "R3"],
    // 백그라운드·셸 문법·따옴표·옵션 값이 있는 래퍼 (감사에서 놓친 꼴)
    ["sleep 1 & rm -rf x", "R3"],
    ["true |& rm -rf x", "R3"],
    ["for f in *; do rm -rf $f; done", "R3"],
    ["if x; then rm -rf y; fi", "R3"],
    ["if rm -rf y; then echo; fi", "R3"],
    ["{ rm -rf x; }", "R3"],
    ["! rm -rf x", "R3"],
    ['"rm" -rf x', "R3"],
    ["env -i PATH=/bin rm -rf x", "R3"],
    ["env -u HOME rm -rf x", "R3"],
    ["FOO='a b' rm -rf x", "R3"],
    ["nice -n 10 rm -rf x", "R3"],
    ["npm test 2>&1 | tee log", "R2"],
    ["npm test &> log", "R2"],
    ["FOO=1 npm test", "R2"],
    ["git -C sub status", "R2"],
    ["bash -c 'npm test'", "R2"],
    ["echo $(date)", "R2"],
  ] as const)("%s → %s", (command, risk) => {
    expect(bash(command)).toBe(risk);
  });
});

describe("riskOf: 도구 종류", () => {
  it.each([
    ["Read", { file_path: "a" }, "R0"],
    ["TaskCreate", { subject: "a" }, "R0"],
    ["TaskUpdate", { taskId: "1", status: "completed" }, "R0"],
    ["Grep", { pattern: "x" }, "R0"],
    ["Glob", { pattern: "*" }, "R0"],
    ["TodoWrite", { todos: [] }, "R0"],
    ["Agent", { description: "d", prompt: "p" }, "R0"],
    ["Edit", { file_path: "a", old_string: "x", new_string: "y" }, "R1"],
    ["Write", { file_path: "a", content: "x" }, "R1"],
    ["mcp__gitea__create_pr", {}, "R2"],
    ["UnknownTool", {}, "R2"],
  ] as const)("%s → %s", (name, input, risk) => {
    expect(riskOf(toToolCall(name, input))).toBe(risk);
  });
});

describe("commandSegments", () => {
  it("체인·파이프·괄호 분리", () => {
    expect(commandSegments("(cd a && rm -rf b) | tee log; echo ok")).toEqual([
      "cd a",
      "rm -rf b",
      "tee log",
      "echo ok",
    ]);
  });
});

describe("계획 승인 위험도", () => {
  it("ExitPlanMode는 실행이 아니라 진행 결정이라 R1, 다른 모르는 도구는 보수적으로 R2", () => {
    expect(riskOf({ kind: "other", name: "ExitPlanMode", input: {} })).toBe("R1");
    expect(riskOf({ kind: "other", name: "WebFetch", input: {} })).toBe("R2");
  });
});

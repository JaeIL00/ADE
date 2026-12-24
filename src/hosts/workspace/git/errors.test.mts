import { describe, expect, it } from "vitest";
import { classifyGitError } from "./errors.mts";

describe("classifyGitError", () => {
  it.each([
    [
      "push",
      " ! [rejected]        main -> main (non-fast-forward)\nerror: failed to push some refs",
      "GIT_PUSH_REJECTED",
    ],
    [
      "push",
      " ! [rejected]        main -> main (fetch first)\nhint: Updates were rejected because the remote contains work",
      "GIT_PUSH_REJECTED",
    ],
    [
      "push",
      "fatal: The current branch feat has no upstream branch.\nTo push the current branch and set the remote as upstream",
      "GIT_NO_UPSTREAM",
    ],
    [
      "push",
      "remote: Invalid username or password.\nfatal: Authentication failed for 'https://github.com/a/b.git/'",
      "GIT_AUTH_FAILED",
    ],
    ["push", "fatal: could not read Username for 'https://github.com': terminal prompts disabled", "GIT_AUTH_FAILED"],
    [
      "push",
      "git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.",
      "GIT_AUTH_FAILED",
    ],
    ["commit", "husky - pre-commit hook exited with code 1 (error)", "GIT_HOOK_FAILED"],
    ["commit", "lint failed\n", "GIT_HOOK_FAILED"],
    ["commit", "nothing to commit, working tree clean", "GIT_NOTHING_TO_COMMIT"],
    ["stage", "fatal: pathspec 'x' did not match any files", "GIT_FAILED"],
    ["pull", "fatal: Not possible to fast-forward, aborting.", "GIT_FAILED"],
    ["pull", "There is no tracking information for the current branch.", "GIT_NO_UPSTREAM"],
    ["pull", "fatal: Authentication failed for 'https://github.com/a/b.git/'", "GIT_AUTH_FAILED"],
    ["pull", "fatal: unable to access 'https://x/': Could not resolve host: x", "GIT_FAILED"],
  ] as const)("%s: %j → %s", (command, stderr, code) => expect(classifyGitError(command, stderr).code).toBe(code));

  it("원인 + 다음 행동 문구를 준다 (DS 13장), force push는 권하지 않는다", () => {
    const rejected = classifyGitError("push", " ! [rejected] main -> main (non-fast-forward)");
    expect(rejected.message).toMatch(/pull/);
    expect(rejected.message).not.toMatch(/force/i);
    expect(classifyGitError("push", "has no upstream branch").message).toMatch(/upstream/);
  });

  it("hook 실패 메시지에 hook 출력을 담는다", () => {
    expect(classifyGitError("commit", "eslint: 3 problems").message).toContain("eslint: 3 problems");
  });

  it("새 브랜치 이름이 이미 있으면 원문 대신 원인과 할 일", () => {
    expect(classifyGitError("branch", "fatal: a branch named 'feat/x' already exists").message).toBe(
      "‘feat/x’ 브랜치가 이미 있습니다. 다른 이름을 쓰거나 그 브랜치로 전환하세요.",
    );
  });
});

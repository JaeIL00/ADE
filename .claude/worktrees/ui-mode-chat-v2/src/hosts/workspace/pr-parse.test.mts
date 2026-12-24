import { describe, expect, it } from "vitest";
import { classifyCliFailure, detectGitHost, hasGiteaMcp, parseGhPr, parseTeaPrs } from "./pr-parse.mts";

const GITEA = ["git.acme.io", "code.corp:3000"];

describe("detectGitHost", () => {
  it.each([
    ["https://github.com/o/r.git", { kind: "github", hostname: "github.com", owner: "o", repo: "r" }],
    ["https://github.com/o/r", { kind: "github", hostname: "github.com", owner: "o", repo: "r" }],
    ["git@github.com:o/r.git", { kind: "github", hostname: "github.com", owner: "o", repo: "r" }],
    ["ssh://git@github.com/o/r.git", { kind: "github", hostname: "github.com", owner: "o", repo: "r" }],
    ["https://user:tok@github.com/o/r.git", { kind: "github", hostname: "github.com", owner: "o", repo: "r" }],
    ["https://github.acme.com/team/app", { kind: "github", hostname: "github.acme.com", owner: "team", repo: "app" }],
    ["git@ghe.acme.com:team/app.git", { kind: "github", hostname: "ghe.acme.com", owner: "team", repo: "app" }],
    ["https://git.acme.io/o/r.git", { kind: "gitea", hostname: "git.acme.io", owner: "o", repo: "r" }],
    ["ssh://git@git.acme.io:2222/o/r.git", { kind: "gitea", hostname: "git.acme.io", owner: "o", repo: "r" }],
    ["http://code.corp:3000/o/r.git", { kind: "gitea", hostname: "code.corp", owner: "o", repo: "r" }],
    ["https://gitlab.com/g/sub/r.git", { kind: null, hostname: "gitlab.com", owner: "g/sub", repo: "r" }],
  ])("%s", (url, host) => {
    expect(detectGitHost(url, GITEA)).toEqual(host);
  });

  it.each(["", "not a url", "/local/path/repo.git", "https://github.com/only"])("해석 불가: %s", (url) => {
    expect(detectGitHost(url, GITEA)).toBeNull();
  });

  it("포트가 다른 Gitea 표기는 일치하지 않음", () => {
    expect(detectGitHost("http://code.corp:4000/o/r.git", GITEA)?.kind).toBeNull();
  });
});

describe("parseGhPr", () => {
  const base = { number: 42, title: "t", url: "https://github.com/o/r/pull/42" };

  it("열림 + 체크·리뷰 요약", () => {
    const json = JSON.stringify({
      ...base,
      state: "OPEN",
      isDraft: false,
      reviewDecision: "APPROVED",
      statusCheckRollup: [
        { status: "COMPLETED", conclusion: "SUCCESS", name: "lint" },
        { status: "COMPLETED", conclusion: "FAILURE", name: "test" },
        { status: "COMPLETED", conclusion: "FAILURE", name: "test" },
        { status: "IN_PROGRESS", conclusion: "" },
        { state: "SUCCESS" },
        { state: "ERROR", context: "ci/deploy" },
      ],
    });
    // 실패한 체크 이름: CheckRun name·StatusContext context, 재실행으로 겹친 이름은 한 번 (목업 16-06)
    expect(parseGhPr(json)).toEqual({
      ...base,
      state: "open",
      checks: { passed: 2, failed: 3, pending: 1, failedNames: ["test", "ci/deploy"] },
      review: "approved",
    });
  });

  it.each([
    [{ state: "OPEN", isDraft: true }, "draft"],
    [{ state: "MERGED", isDraft: false }, "merged"],
    [{ state: "CLOSED", isDraft: true }, "closed"],
  ])("상태 %o → %s, 체크 없으면 null", (fields, state) => {
    const pr = parseGhPr(JSON.stringify({ ...base, ...fields, statusCheckRollup: [], reviewDecision: "" }));
    expect(pr).toMatchObject({ state, checks: null, review: null });
  });
});

describe("parseTeaPrs", () => {
  const list = JSON.stringify([
    { index: "3", title: "other", state: "open", url: "u3", head: "feat/x" },
    { index: "7", title: "WIP: mine", state: "open", url: "u7", head: "feat/me" },
  ]);

  it("브랜치의 PR, WIP 제목은 초안", () => {
    expect(parseTeaPrs(list, "feat/me")).toEqual({
      number: 7,
      title: "WIP: mine",
      state: "draft",
      url: "u7",
      checks: null,
      review: null,
    });
  });

  it("없으면 null", () => {
    expect(parseTeaPrs(list, "main")).toBeNull();
  });
});

describe("classifyCliFailure", () => {
  it.each([
    ["ENOENT", "", "notFound"],
    [1, 'no pull requests found for branch "feat"', "noPr"],
    [4, "To get started with GitHub CLI, please run:  gh auth login", "unauthenticated"],
    [1, "Error: No gitea login configured", "unauthenticated"],
    [1, "HTTP 502: bad gateway", "failed"],
  ] as const)("%s %s → %s", (code, stderr, kind) => {
    expect(classifyCliFailure(code, stderr)).toBe(kind);
  });
});

describe("hasGiteaMcp", () => {
  it.each([
    ['{"mcpServers":{"gitea-mcp":{"command":"x"}}}', true],
    ['{"mcpServers":{"github":{}}}', false],
    ["{}", false],
    ["not json", false],
  ])("%s → %s", (json, expected) => {
    expect(hasGiteaMcp(json)).toBe(expected);
  });
});

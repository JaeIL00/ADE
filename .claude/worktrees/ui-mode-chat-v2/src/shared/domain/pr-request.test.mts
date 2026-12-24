import { describe, expect, it } from "vitest";
import { type PrRequestContext, buildPrRequest, extractPrRules, extractPrUrl, parsePrRequest } from "./pr-request.mts";

const base: PrRequestContext = {
  host: { kind: "github", hostname: "github.com", owner: "o", repo: "r" },
  tool: "gh",
  mode: { kind: "create" },
  base: "main",
  head: "feat/login",
  draft: false,
  assignMe: true,
  template: { path: ".github/PULL_REQUEST_TEMPLATE.md", body: "## 요약\n\n## 테스트\n" },
  commits: [
    { shortHash: "a1b2c3d", subject: "[feat] 로그인 추가" },
    { shortHash: "e4f5a6b", subject: "[test] 로그인 테스트" },
  ],
  diffStat: [{ path: "src/login.mts", added: 40, deleted: 2 }],
  rules: "PR은 한국어로 작성",
};

describe("buildPrRequest", () => {
  it("GitHub 만들기 (템플릿·규칙 포함)", () => {
    expect(buildPrRequest(base)).toMatchSnapshot();
  });

  it("Gitea 초안 (tea, 템플릿 없음, 규칙 없음)", () => {
    expect(
      buildPrRequest({
        ...base,
        host: { kind: "gitea", hostname: "git.acme.io", owner: "team", repo: "app" },
        tool: "tea",
        draft: true,
        assignMe: false,
        template: null,
        rules: null,
      }),
    ).toMatchSnapshot();
  });

  it("수정 모드와 Gitea MCP", () => {
    const text = buildPrRequest({
      ...base,
      host: { kind: "gitea", hostname: "git.acme.io", owner: "team", repo: "app" },
      tool: "giteaMcp",
      mode: { kind: "edit", number: 7, url: "https://git.acme.io/team/app/pulls/7" },
    });
    expect(text).toContain("PR #7의 제목과 본문");
    expect(text).toContain("Gitea MCP 도구로 PR을 #7 수정하세요");
  });

  it("변경 파일이 많으면 30개까지 보이고 나머지는 개수", () => {
    const diffStat = Array.from({ length: 35 }, (_, index) => ({ path: `f${index}.ts`, added: 1, deleted: 0 }));
    const text = buildPrRequest({ ...base, diffStat });
    expect(text).toContain("f29.ts");
    expect(text).not.toContain("f30.ts");
    expect(text).toContain("… 외 5개 파일");
  });
});

describe("buildPrRequest 작업 계획", () => {
  const plan = {
    goal: "검사 성능 로깅",
    steps: [{ name: "절차 조사", summary: "문서 3개" }],
    decisions: ["커밋 금지"],
    checks: [{ command: "npm test", passed: true }],
    freshness: "fresh" as const,
  };
  it("계획이 있으면 작업 계획 절과 Testing·Risk·How to revert 안내", () => {
    const text = buildPrRequest({ ...base, plan });
    expect(text).toContain("## 작업 계획");
    expect(text).toContain("- 목표: 검사 성능 로깅");
    expect(text).toContain("1. 절차 조사 — 문서 3개");
    expect(text).toContain("`npm test` 통과 (지금 코드 기준)");
    expect(text).toContain("Testing · Risk · How to revert 칸을 이 내용으로 채우세요.");
    expect(buildPrRequest(base)).not.toContain("## 작업 계획");
  });
  it("검사 뒤 코드가 바뀌었으면 제목에 표시", () => {
    const text = buildPrRequest({ ...base, plan: { ...plan, freshness: "stale" } });
    expect(text).toContain("검사 결과 (검사 뒤 코드가 바뀜)");
    expect(text).not.toContain("(지금 코드 기준)");
  });
  it("같은지 모르면 바뀌었다고도 지금 코드라고도 쓰지 않음", () => {
    const text = buildPrRequest({ ...base, plan: { ...plan, freshness: "unknown" } });
    expect(text).toContain("- 검사 결과:");
    expect(text).not.toContain("(검사 뒤 코드가 바뀜)");
    expect(text).not.toContain("(지금 코드 기준)");
  });
  it("계획 절이 있어도 요약을 다시 읽음", () => {
    expect(parsePrRequest(buildPrRequest({ ...base, plan }))).toEqual(parsePrRequest(buildPrRequest(base)));
  });
});

describe("parsePrRequest", () => {
  it("보낸 요청을 다시 읽어 요약 (만들기·템플릿·규칙)", () => {
    expect(parsePrRequest(buildPrRequest(base))).toEqual({
      mode: { kind: "create" },
      title: "GitHub PR을 만들어 주세요.",
      hostName: "GitHub",
      repo: "github.com/o/r",
      base: "main",
      head: "feat/login",
      draft: false,
      assignMe: true,
      template: ".github/PULL_REQUEST_TEMPLATE.md",
      commits: ["a1b2c3d", "e4f5a6b"],
      files: 1,
      lines: { added: 40, deleted: 2 },
      rules: true,
    });
  });

  it("Gitea 수정·초안·템플릿 없음·커밋 없음", () => {
    const summary = parsePrRequest(
      buildPrRequest({
        ...base,
        host: { kind: "gitea", hostname: "git.acme.io", owner: "team", repo: "app" },
        tool: "tea",
        mode: { kind: "edit", number: 7, url: "https://git.acme.io/team/app/pulls/7" },
        draft: true,
        assignMe: false,
        template: null,
        commits: [],
        diffStat: [],
        rules: null,
      }),
    );
    expect(summary).toMatchObject({
      mode: { kind: "edit", number: 7 },
      hostName: "Gitea",
      draft: true,
      assignMe: false,
      template: null,
      commits: [],
      files: 0,
      rules: false,
    });
  });

  it("파일이 많아 일부만 실렸으면 파일 수는 전체, 줄 합계는 모름", () => {
    const diffStat = Array.from({ length: 35 }, (_, index) => ({ path: `f${index}.ts`, added: 1, deleted: 0 }));
    expect(parsePrRequest(buildPrRequest({ ...base, diffStat }))).toMatchObject({ files: 35, lines: null });
  });

  it("템플릿 본문에 '## 커밋' 제목이 있어도 실제 커밋 목록을 읽음", () => {
    const template = { path: "t.md", body: "## 커밋\n\n- 여기에 적기" };
    expect(parsePrRequest(buildPrRequest({ ...base, template }))?.commits).toEqual(["a1b2c3d", "e4f5a6b"]);
  });

  it("사용자가 직접 쓴 글은 요청이 아님", () => {
    expect(parsePrRequest("GitHub PR을 만들어 주세요.")).toBeNull();
    expect(parsePrRequest("PR 만들어줘")).toBeNull();
  });
});

describe("extractPrUrl", () => {
  it.each([
    ["Created https://github.com/o/r/pull/42", { url: "https://github.com/o/r/pull/42", number: 42 }],
    [
      "PR: <https://git.acme.io:3000/team/app/pulls/7>.",
      { url: "https://git.acme.io:3000/team/app/pulls/7", number: 7 },
    ],
    ["[PR](https://ghe.corp/g/sub/r/pull/3)", { url: "https://ghe.corp/g/sub/r/pull/3", number: 3 }],
    ["see https://github.com/o/r/issues/5", null],
    ["no url here", null],
  ])("%s", (text, expected) => {
    expect(extractPrUrl(text)).toEqual(expected);
  });
});

describe("extractPrRules", () => {
  const md = [
    "# 가이드",
    "## 함수 작성",
    "화살표 함수",
    "## GitHub 커밋 & PR 작성 규칙",
    "### 커밋 메시지",
    "한국어",
    "### PR 작성 규칙",
    "템플릿을 따를 것",
    "## Slack PR 노티",
    "채널 C123",
    "## Slack 메시지 삭제",
    "xoxb-106924-abc-DEF",
  ].join("\n");

  it("PR 규칙 절만 (하위 제목 포함, 다음 같은 단계 제목 전까지), Slack 절은 제외", () => {
    const rules = extractPrRules(md) ?? "";
    expect(rules.startsWith("## GitHub 커밋 & PR 작성 규칙")).toBe(true);
    expect(rules).toContain("템플릿을 따를 것");
    expect(rules).not.toContain("Slack");
    expect(rules).not.toContain("xoxb");
  });

  it("코드 펜스 안의 제목은 절 경계가 아님", () => {
    const withFence = [
      "## PR 작성 규칙",
      "양식:",
      "```markdown",
      "## 변경 사항 요약",
      "```",
      "끝까지 포함",
      "## 다음",
    ].join("\n");
    expect(extractPrRules(withFence)).toContain("끝까지 포함");
  });

  it("절 안의 토큰은 가림, 없으면 null", () => {
    expect(extractPrRules("## PR 규칙\ntoken ghp_abcdefghijklmnopqrstuvwxyz0123\n")).toBe("## PR 규칙\ntoken [숨김]");
    expect(extractPrRules("## 기타\n내용")).toBeNull();
  });
});

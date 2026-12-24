import { describe, expect, it } from "vitest";
import {
  type SkillEntry,
  commandNameOf,
  filterSkills,
  matchRange,
  mergeSkills,
  skillQueryOf,
  inlineSkillQueryOf,
  applyInlineSkill,
  skillSectionOf,
  splitSkillName,
  terminalOnlyMatches,
  blocksUnknownCommand,
  appCommandOf,
  withAppCommands,
} from "./skill.mts";

const entry = (name: string, source: SkillEntry["source"], description = ""): SkillEntry => ({
  name,
  description,
  argumentHint: "",
  source,
});

describe("mergeSkills", () => {
  it("중복 제거(스캔 출처 유지, 빈 설명 보충), 터미널 전용 제외, 출처·이름 순", () => {
    const merged = mergeSkills(
      [entry("review", "project"), entry("deploy", "user", "배포"), entry("fd:design", "plugin", "디자인")],
      [
        { name: "review", description: "리뷰", argumentHint: "<pr>" },
        { name: "login", description: "로그인", argumentHint: "", builtin: true },
        { name: "compact", description: "요약", argumentHint: "", builtin: true },
      ],
    );
    expect(merged.map((e) => [e.name, e.source, e.description])).toEqual([
      ["review", "project", "리뷰"],
      ["deploy", "user", "배포"],
      ["fd:design", "plugin", "디자인"],
      ["compact", "builtin", "요약"],
    ]);
    expect(merged[0]?.argumentHint).toBe("<pr>");
  });
});

describe("filterSkills", () => {
  const entries = [entry("simplify", "user"), entry("review", "user", "simple check"), entry("deploy", "user")];
  it("이름만 검색: 설명에만 있는 글자는 일치하지 않음", () => {
    expect(filterSkills(entries, "sim").map((e) => e.name)).toEqual(["simplify"]);
    expect(filterSkills(entries, "check")).toEqual([]);
    expect(filterSkills(entries, "").map((e) => e.name)).toEqual(["simplify", "review", "deploy"]);
  });

  it("순위: 전체 이름 앞부분 → 네임스페이스 뺀 이름 앞부분 → 이름 포함, 대소문자 무시", () => {
    const ranked = [
      entry("code-review", "user"),
      entry("sp:requesting-review", "plugin"),
      entry("sp:review-pr", "plugin"),
      entry("review", "user"),
    ];
    expect(filterSkills(ranked, "REV").map((e) => e.name)).toEqual([
      "review",
      "sp:review-pr",
      "code-review",
      "sp:requesting-review",
    ]);
  });
});

describe("입력 파싱", () => {
  it("팔레트는 공백 전까지, 명령 이름은 공백 뒤 인자 입력 중", () => {
    expect([skillQueryOf("/"), skillQueryOf("/rev"), skillQueryOf("/rev x"), skillQueryOf("hi /x")]).toEqual([
      "",
      "rev",
      null,
      null,
    ]);
    expect([commandNameOf("/review 12"), commandNameOf("/review")]).toEqual(["review", null]);
  });

  it("글 중간 / 는 공백 뒤일 때만, 커서 앞까지, 경로는 아님", () => {
    const text = "PR 리뷰해줘 /co";
    expect(inlineSkillQueryOf(text, text.length)).toEqual({ query: "co", start: 8 });
    expect(inlineSkillQueryOf("리뷰 /", 4)).toEqual({ query: "", start: 3 });
    expect(inlineSkillQueryOf("/co", 3)).toBeNull();
    expect(inlineSkillQueryOf("a/co", 4)).toBeNull();
    expect(inlineSkillQueryOf("a /tmp/x", 8)).toBeNull();
    expect(inlineSkillQueryOf("a /co b", 7)).toBeNull();
    expect(inlineSkillQueryOf("a /co b", 5)).toEqual({ query: "co", start: 2 });
  });

  it("글 중간 스킬 선택은 그 자리만 바꾸고 커서는 뒤로", () => {
    const text = "먼저 /co 그리고";
    const inline = inlineSkillQueryOf(text, 6);
    expect(inline && applyInlineSkill(text, inline, 6, "code-review")).toEqual({
      text: "먼저 /code-review  그리고",
      caret: 16,
    });
  });
});

describe("팔레트 표시 (UX 2)", () => {
  const entry = (name: string, source: SkillEntry["source"]): SkillEntry => ({
    name,
    description: "",
    argumentHint: "",
    source,
  });

  it("플러그인 네임스페이스 분리", () => {
    expect([splitSkillName("superpowers:brainstorming"), splitSkillName("deploy")]).toEqual([
      { namespace: "superpowers", base: "brainstorming" },
      { namespace: null, base: "deploy" },
    ]);
  });

  it("섹션 제목: 출처, 플러그인은 네임스페이스까지", () => {
    expect(
      [entry("deploy", "project"), entry("a", "user"), entry("sp:b", "plugin"), entry("init", "builtin")].map(
        skillSectionOf,
      ),
    ).toEqual(["프로젝트", "사용자", "플러그인 · sp", "내장"]);
  });

  it("검색어 일치 구간: 대소문자 무시, 없거나 빈 검색어면 null", () => {
    expect([matchRange("Code-Review", "rev"), matchRange("deploy", "x"), matchRange("deploy", "")]).toEqual([
      [5, 8],
      null,
      null,
    ]);
  });
});

describe("terminalOnlyMatches (목업 07-05)", () => {
  it("입력으로 시작하는 터미널 전용 명령, 빈 입력은 없음", () => {
    expect(terminalOnlyMatches("log")).toEqual(["login", "login-method", "logout"]);
    expect(terminalOnlyMatches("doctor")).toEqual(["doctor"]);
    expect(terminalOnlyMatches("")).toEqual([]);
    expect(terminalOnlyMatches("commit")).toEqual([]);
  });
});

describe("앱 명령 (목업 14-12 /permissions)", () => {
  it("목록 끝에 앱 명령, 같은 이름의 다른 명령은 뺌", () => {
    const merged = withAppCommands([
      { name: "commit", description: "", argumentHint: "", source: "project" },
      { name: "clear", description: "SDK", argumentHint: "", source: "builtin" },
    ]);
    expect(merged.map((entry) => `${entry.source}:${entry.name}`)).toEqual([
      "project:commit",
      "app:permissions",
      "app:clear",
      "app:resume",
    ]);
  });

  it("앱 명령만 쓴 글이면 그 명령 (인자가 있거나 다른 명령이면 아님)", () => {
    expect(appCommandOf(" /permissions ")).toBe("permissions");
    expect(appCommandOf("/clear 지금")).toBeNull();
    expect(appCommandOf("/compact")).toBeNull();
  });

  it("앱이 처리하는 명령은 터미널 전용 안내에서 뺌", () => {
    expect(terminalOnlyMatches("perm")).toEqual([]);
    expect(terminalOnlyMatches("res")).toEqual([]);
  });
});

describe("blocksUnknownCommand (목업 07-06b)", () => {
  it("세션 뒤 명령 이름처럼 보이는 입력만 막음, 경로는 글로", () => {
    expect(blocksUnknownCommand("comit", true)).toBe(true);
    expect(blocksUnknownCommand("comit", false)).toBe(false);
    expect(blocksUnknownCommand("Users/jay/a.png", true)).toBe(false);
    expect(blocksUnknownCommand("tmp.log", true)).toBe(false);
    expect(blocksUnknownCommand("", true)).toBe(false);
  });

  it("터미널 전용 명령은 세션 전에도 막음 (보내도 실행되지 않음)", () => {
    expect(blocksUnknownCommand("login", false)).toBe(true);
    expect(blocksUnknownCommand("doct", false)).toBe(true);
  });
});

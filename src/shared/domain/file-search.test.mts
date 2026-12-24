import { describe, expect, it } from "vitest";
import { applyMention, mentionQueryOf, rankPaths, withDirs } from "./file-search.mts";

const PATHS = [
  "README.md",
  "src/login/LoginForm.tsx",
  "src/login.ts",
  "src/greet.ts",
  "docs/plans/login-flow.md",
  "src/utils/logger.mts",
];

describe("rankPaths", () => {
  it("파일명 앞부분 > 파일명 포함 > 경로 포함 > 글자 순서, 같으면 짧은 경로", () => {
    expect(rankPaths(PATHS, "login", 10)).toEqual([
      "src/login.ts",
      "src/login/LoginForm.tsx",
      "docs/plans/login-flow.md",
    ]);
    expect(rankPaths(PATHS, "sgt", 10)[0]).toBe("src/greet.ts");
    expect(rankPaths(PATHS, "zzz", 10)).toEqual([]);
  });

  it("이름이 검색어와 같으면(확장자 제외) 더 짧은 앞부분 일치보다 위", () => {
    expect(rankPaths(["src/cli/button-group.tsx", "button.tsx", "src/Button/"], "button", 10)).toEqual([
      "button.tsx",
      "src/Button/",
      "src/cli/button-group.tsx",
    ]);
  });

  it("빈 검색어는 얕은 경로부터, limit 적용", () => {
    expect(rankPaths(PATHS, "", 2)).toEqual(["README.md", "src/greet.ts"]);
  });
});

describe("withDirs", () => {
  it("상위 폴더를 끝 / 로 한 번씩 더함", () => {
    expect(withDirs(["README.md", "src/a.ts", "src/b/c.ts"])).toEqual([
      "README.md",
      "src/a.ts",
      "src/b/c.ts",
      "src/",
      "src/b/",
    ]);
  });

  it("폴더 이름 일치는 폴더도 순위에", () => {
    expect(rankPaths(withDirs(PATHS), "login", 2)).toEqual(["src/login/", "src/login.ts"]);
  });
});

describe("mentionQueryOf", () => {
  it.each([
    ["@", 1, { query: "", start: 0 }],
    ["보기 @src/lo", 10, { query: "src/lo", start: 3 }],
    ["a@b.com", 7, null],
    ["@done 다음", 8, null],
    ["첫 줄\n@log", 8, { query: "log", start: 4 }],
  ])("%j (커서 %i)", (text, caret, expected) => expect(mentionQueryOf(text, caret)).toEqual(expected));
});

describe("applyMention", () => {
  it("검색어를 @경로 + 공백으로 바꾸고 커서는 그 뒤", () => {
    const text = "이 파일 @lo 봐줘";
    const mention = mentionQueryOf(text, 8);
    expect(mention && applyMention(text, mention, 8, "src/login.ts")).toEqual({
      text: "이 파일 @src/login.ts  봐줘",
      caret: 19,
    });
  });
});

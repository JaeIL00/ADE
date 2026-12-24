import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- 테스트는 Node에서 실행되고 앱에 포함되지 않음 (CSS 원문을 읽는 용도)
import { readFileSync } from "node:fs";

// vitest는 CSS ?raw import를 빈 문자열로 줌(css 처리 꺼짐) → 파일을 직접 읽음 (예전엔 검사가 빈 문자열에 늘 통과)
const theme = readFileSync(new URL("./theme.css", import.meta.url), "utf8");

const namesOf = (prefix: string): readonly string[] =>
  [...theme.matchAll(new RegExp(`--${prefix}-([a-z0-9-]+):`, "g"))].map((match) => match[1] ?? "");

describe("Tailwind 테마 토큰", () => {
  it("색 이름이 글자 크기 이름과 겹치지 않음 (text-* 클래스가 색까지 바꾸는 사고 방지)", () => {
    const sizes = new Set(namesOf("text").filter((name) => !name.includes("--")));
    expect(namesOf("color").filter((name) => sizes.has(name))).toEqual([]);
  });
});

describe("검색 필드 지우기 버튼", () => {
  it("Chromium 기본 파란 × 대신 글자색 아이콘 (appearance 해제 + 토큰 배경 + 마스크)", () => {
    const rule = /::-webkit-search-cancel-button\s*\{([^}]*)\}/.exec(theme)?.[1] ?? "";
    expect(rule).toContain("appearance: none");
    expect(rule).toContain("background-color: var(--text-tertiary)");
    expect(rule).toContain("mask: url(");
  });
});

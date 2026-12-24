import { describe, expect, it } from "vitest";

// 화면 문구에 앱 내부 프로세스 이름을 쓰지 않음 (DN·EE): "Host"·"Agent" 대신 HOST_LABEL("Claude 연결"·"파일·Git"·"터미널")
const SOURCES = import.meta.glob<string>(["../**/*.tsx", "../**/*.mts", "!../**/*.test.*"], {
  query: "?raw",
  import: "default",
  eager: true,
});

// 한국어가 든 문자열 리터럴 (주석 줄 제외)
const koreanLiterals = (source: string): readonly string[] =>
  source
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .flatMap((line) => [...line.matchAll(/(["`])((?:(?!\1).)*[가-힣](?:(?!\1).)*)\1/g)].map((match) => match[2] ?? ""));

// 개발용 브라우저 미리보기 문구는 사용자 화면이 아님
const ALLOWED = ["브라우저 미리보기"];

describe("화면 문구의 내부 용어", () => {
  it("한국어 문구에 Host·Agent를 쓰지 않음", () => {
    const found = Object.entries(SOURCES).flatMap(([file, source]) =>
      koreanLiterals(source)
        .filter((text) => /\b(Host|Agent)\b/.test(text) && !ALLOWED.some((allowed) => text.includes(allowed)))
        .map((text) => `${file}: ${text}`),
    );
    expect(found).toEqual([]);
  });
});

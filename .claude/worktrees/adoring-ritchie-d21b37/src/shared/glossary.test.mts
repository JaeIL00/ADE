import { describe, expect, it } from "vitest";

// 화면 문구 용어 (DS 13: 기술 용어는 원문 stage·commit·push·diff, 동작 동사는 한국어 "커밋"·"푸시"·"풀", 세션은 "대화")
// 같은 개념을 다른 말로 쓰면 실패 (BL·67회차: "스테이지"·"pull하세요"·"세션 오류"가 섞여 있었음)
const SOURCES = import.meta.glob<string>(["../renderer/**/*.{mts,tsx}", "../hosts/**/*.mts", "../main/**/*.mts"], {
  query: "?raw",
  import: "default",
  eager: true,
});

const BANNED: readonly { readonly word: string; readonly use: string }[] = [
  { word: "스테이지", use: "stage" },
  { word: "스테이징", use: "stage" },
  { word: "pull하", use: "풀하" },
  { word: "push하", use: "푸시하" },
  { word: "Claude 세션", use: "대화" },
];

// 문자열 리터럴만 (주석의 설명은 제외)
const literalsOf = (source: string): readonly string[] =>
  [...source.matchAll(/"([^"\n]*)"|`([^`]*)`/g)].map((match) => match[1] ?? match[2] ?? "");

describe("화면 문구 용어", () => {
  it("같은 개념은 같은 말로", () => {
    const found = Object.entries(SOURCES)
      .filter(([file]) => !/\.test\.mts$/.test(file))
      .flatMap(([file, source]) =>
        literalsOf(source).flatMap((text) =>
          BANNED.filter(({ word }) => text.includes(word)).map(({ word, use }) => `${file}: "${word}" → "${use}"`),
        ),
      );
    expect(Object.keys(SOURCES).length).toBeGreaterThan(100);
    expect(found).toEqual([]);
  });
});

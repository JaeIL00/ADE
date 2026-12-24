import { describe, expect, it } from "vitest";
import { labelMatch, pathMatch, fuzzyMatch } from "./match-highlight.mts";

describe("labelMatch", () => {
  it("대소문자 무시 부분 문자열 한 곳, 없으면 빈 배열", () => {
    expect(labelMatch("코드 검색", "검색")).toEqual([[3, 5]]);
    expect(labelMatch("README.md", "read")).toEqual([[0, 4]]);
    expect(labelMatch("새 창", "")).toEqual([]);
    expect(labelMatch("새 창", "x")).toEqual([]);
  });
});

describe("pathMatch", () => {
  it("파일명에 있으면 파일명만", () => {
    expect(pathMatch("src/components/LoginForm.tsx", "login")).toEqual({ name: [[0, 5]], dir: [] });
  });

  it("파일명에 없고 경로에 있으면 경로 쪽 (목업 03-05 경로 일치)", () => {
    expect(pathMatch("src/log/format.mts", "log")).toEqual({ name: [], dir: [[4, 7]] });
  });

  it("글자 순서 일치는 흩어진 글자, 이웃은 합침, 폴더·파일명에 나눔", () => {
    expect(pathMatch("src/hooks/useLoginFlow.mts", "srlf")).toEqual({
      name: [
        [3, 4],
        [8, 9],
      ],
      dir: [[0, 2]],
    });
  });

  it("검색어가 없으면 강조 없음", () => {
    expect(pathMatch("README.md", "")).toEqual({ name: [], dir: [] });
  });
});

describe("fuzzyMatch (목업 08-15 브랜치 메뉴 일치 글자)", () => {
  it("이어진 부분이 있으면 그것, 없으면 순서대로 맞은 글자, 없으면 빈 배열", () => {
    expect(fuzzyMatch("feat/login", "login")).toEqual([[5, 10]]);
    expect(fuzzyMatch("feat/login", "fl")).toEqual([
      [0, 1],
      [5, 6],
    ]);
    expect(fuzzyMatch("main", "zz")).toEqual([]);
    expect(fuzzyMatch("main", "")).toEqual([]);
  });
});

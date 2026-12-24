import { describe, expect, it } from "vitest";
import { terminalLinksOf } from "./terminal-links.mts";

describe("terminalLinksOf", () => {
  it("테스트 실패 위치: 경로:줄:열", () => {
    expect(terminalLinksOf(" ❯ src/components/LoginForm.test.tsx:42:31")).toEqual([
      { kind: "file", start: 3, end: 42, path: "src/components/LoginForm.test.tsx", line: 42, column: 31 },
    ]);
  });

  it("tsc 형식 괄호 앞·절대 경로·줄 없는 경로", () => {
    expect(terminalLinksOf("src/a.ts(3,5): error")).toEqual([
      { kind: "file", start: 0, end: 8, path: "src/a.ts", line: null, column: null },
    ]);
    expect(terminalLinksOf("at /Users/me/app/src/b.mts:7")[0]).toMatchObject({
      path: "/Users/me/app/src/b.mts",
      line: 7,
    });
  });

  it("개발 서버 주소, 끝의 문장 부호는 빼고 주소 안의 경로는 경로로 보지 않음", () => {
    expect(terminalLinksOf("  ➜  Local:   http://localhost:5173/.")).toEqual([
      { kind: "url", start: 14, end: 36, url: "http://localhost:5173/" },
    ]);
    expect(terminalLinksOf("see https://example.com/docs/a.html")).toHaveLength(1);
  });

  it("이름만·버전 번호는 링크가 아님", () => {
    expect(terminalLinksOf("App.tsx v1.2.3 ok")).toEqual([]);
  });
});

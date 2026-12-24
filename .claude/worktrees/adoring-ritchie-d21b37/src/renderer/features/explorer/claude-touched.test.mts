import { describe, expect, it } from "vitest";
import type { ChatTurn } from "../../stores/chat.mts";
import { claudeTouchedPaths, latestEditOf } from "./claude-touched.mts";

const turn = (tools: Record<string, unknown>): ChatTurn => ({ tools }) as unknown as ChatTurn;
const tool = (kind: string, path: string, isError = false, done = true) => ({
  tool: { kind, path },
  result: done ? { text: "", isError } : null,
});

describe("claudeTouchedPaths", () => {
  it("성공한 편집·작성만, 프로젝트 기준, 중복 없이 정렬", () => {
    const turns = [
      turn({ a: tool("edit", "/p/src/b.ts"), b: tool("read", "/p/src/r.ts") }),
      turn({ c: tool("write", "src/a.ts"), d: tool("edit", "/p/src/b.ts"), e: tool("edit", "/p/x.ts", true) }),
      turn({ f: tool("edit", "/p/y.ts", false, false), g: tool("edit", "/elsewhere/z.ts") }),
    ];
    expect(claudeTouchedPaths(turns, "/p")).toEqual(["src/a.ts", "src/b.ts"]);
  });
});

describe("latestEditOf", () => {
  const edits = { "src/a.ts": 10, "src/deep/b.ts": 30, "srcx/c.ts": 99 };
  it("파일은 자기 시각, 접힌 폴더는 안쪽 가장 최근 (이름이 비슷한 형제 폴더는 제외)", () => {
    expect(latestEditOf(edits, "src/a.ts", false)).toBe(10);
    expect(latestEditOf(edits, "src", true)).toBe(30);
    expect(latestEditOf(edits, "lib", true)).toBe(0);
  });
});

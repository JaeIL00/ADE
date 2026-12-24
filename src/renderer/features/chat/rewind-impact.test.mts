import { describe, expect, it } from "vitest";
import type { ChatTurn } from "../../stores/chat.mts";
import { rewindImpactOf, rewindImpactText } from "./rewind-impact.mts";

// 필요한 필드만 채운 턴
const turn = (id: string, origin: "user" | "auto", touched: readonly string[] | null): ChatTurn =>
  ({ id, origin, end: touched === null ? null : { touchedPaths: touched } }) as unknown as ChatTurn;

describe("rewindImpactOf (목업 14-06)", () => {
  const turns = [
    turn("t1", "user", ["src/a.ts"]),
    turn("t2", "user", ["src/b.ts", "src/a.ts"]),
    turn("t3", "auto", ["src/c.ts"]),
    turn("t4", "user", null),
  ];
  it("대상 턴부터 끝까지: 사용자 메시지 수(자동 턴 제외)와 바뀐 파일(중복 없이, 진행 중 턴은 없음)", () => {
    expect(rewindImpactOf(turns, "t2")).toEqual({ messages: 2, paths: ["src/b.ts", "src/a.ts", "src/c.ts"] });
    expect(rewindImpactOf(turns, "t4")).toEqual({ messages: 1, paths: [] });
    expect(rewindImpactOf(turns, "없음")).toBeNull();
  });
  it("대화는 사라지고 파일은 남는다고 나눠 말함", () => {
    expect(rewindImpactText({ messages: 2, paths: ["src/a.ts" as never] })).toEqual({
      chat: "메시지 2개와 그 응답이 대화에서 사라집니다.",
      files: "이 사이에 바뀐 파일 1개는 그대로 남습니다.",
    });
    expect(rewindImpactText({ messages: 1, paths: [] }).files).toBe("이 사이에 바뀐 파일은 없습니다.");
  });
});

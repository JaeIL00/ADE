import { describe, expect, it } from "vitest";
import type { BlockId, ToolUseId } from "#shared/domain/brand.mts";
import { findTurns, occurrences, stepMatch } from "./chat-find.mts";

const b = (id: string) => id as BlockId;
const turn = (userText: string | null, text: string, thinking = "") => ({
  userText,
  items: [
    { kind: "block" as const, id: b("t") },
    { kind: "tool" as const, id: "tu" as ToolUseId },
    { kind: "block" as const, id: b("x") },
  ],
  blocks: {
    t: { id: b("t"), kind: "thinking" as const, text: thinking },
    x: { id: b("x"), kind: "text" as const, text },
  },
});

describe("대화에서 찾기", () => {
  it("사용자 메시지와 본문에서 대소문자 무시로, 생각은 제외", () => {
    const turns = [turn("로그인 폼", "만들었습니다"), turn("테스트", "LoginForm 추가", "login 생각"), turn(null, "끝")];
    expect(findTurns(turns, "login")).toEqual([1]);
    expect(findTurns(turns, "로그인")).toEqual([0]);
    expect(findTurns(turns, "  ")).toEqual([]);
  });

  it("응답 중에 보낸 메시지도 찾음", () => {
    const base = turn("처음", "본문");
    const message = { kind: "message" as const, id: "m2", text: "끼어든 말", attachments: [] };
    expect(findTurns([{ ...base, items: [...base.items, message] }], "끼어든")).toEqual([0]);
  });

  it("다음·이전은 끝에서 처음으로", () => {
    expect(stepMatch(2, 3, 1)).toBe(0);
    expect(stepMatch(0, 3, -1)).toBe(2);
    expect(stepMatch(0, 0, 1)).toBe(0);
  });

  it("글 안의 위치 (겹치지 않게 차례로)", () => {
    expect(occurrences("Login login LOGIN", "login")).toEqual([0, 6, 12]);
    expect(occurrences("abc", "")).toEqual([]);
  });
});

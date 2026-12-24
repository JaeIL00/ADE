import { describe, expect, it } from "vitest";
import { promptOwnerOf, promptStatusLabel, promptStatusOf, stickyPromptAt } from "./sticky-prompt.mts";

const turns = [{ userText: "첫 질문" }, { userText: null }, { userText: "" }, { userText: "넷째 질문" }];

describe("promptOwnerOf", () => {
  it("프롬프트가 있으면 자기 자신", () => {
    expect(promptOwnerOf(turns, 0)).toBe(0);
    expect(promptOwnerOf(turns, 3)).toBe(3);
  });

  it("프롬프트 없는 턴은 앞쪽 가장 가까운 프롬프트 턴", () => {
    expect(promptOwnerOf(turns, 1)).toBe(0);
  });

  it("첨부만 보낸 턴(빈 텍스트)도 프롬프트로 침", () => {
    expect(promptOwnerOf(turns, 2)).toBe(2);
  });

  it("앞에 프롬프트가 하나도 없으면 null", () => {
    expect(promptOwnerOf([{ userText: null }], 0)).toBeNull();
  });
});

describe("stickyPromptAt", () => {
  const base = { owner: 1, promptBottom: 100, scrollTop: 500 };

  it("원래 말풍선이 상단에 보이면 숨김", () => {
    expect(stickyPromptAt({ ...base, promptBottom: 520 })).toBeNull();
  });

  it("말풍선이 위로 사라지면 그 턴을 고정", () => {
    expect(stickyPromptAt(base)).toBe(1);
  });

  it("말풍선 아래쪽이 상단 줄과 딱 맞으면 고정", () => {
    expect(stickyPromptAt({ ...base, promptBottom: 500 })).toBe(1);
  });

  it("말풍선이 앞 턴에 있으면(프롬프트 없는 턴) 주인 프롬프트를 고정", () => {
    expect(stickyPromptAt({ ...base, promptBottom: null })).toBe(1);
  });

  it("프롬프트 주인이 없으면 숨김", () => {
    expect(stickyPromptAt({ ...base, owner: null })).toBeNull();
  });
});

describe("promptStatusOf", () => {
  const end = (ending: "completed" | "interrupted" | "error" | "maxTurns", changed = 0) => ({
    end: { ending, touchedPaths: Array.from({ length: changed }, (_, index) => `f${index}`) },
  });

  it("응답 중이면 끝 정보와 상관없이 응답 중", () => {
    expect(promptStatusOf({ end: null }, true)).toEqual({ kind: "running" });
  });

  it("끝난 턴은 변경 파일 수와 함께, 끝 정보가 없으면 표시 없음", () => {
    expect(promptStatusOf(end("completed", 3), false)).toEqual({ kind: "done", changed: 3 });
    expect(promptStatusOf(end("maxTurns"), false)).toEqual({ kind: "done", changed: 0 });
    expect(promptStatusOf({ end: null }, false)).toBeNull();
  });

  it("중단·오류", () => {
    expect(promptStatusOf(end("interrupted"), false)).toEqual({ kind: "interrupted" });
    expect(promptStatusOf(end("error"), false)).toEqual({ kind: "error" });
  });
});

describe("promptStatusLabel", () => {
  it("변경 파일이 있을 때만 수를 붙임", () => {
    expect(promptStatusLabel({ kind: "done", changed: 3 })).toBe("완료 · 파일 3개 변경");
    expect(promptStatusLabel({ kind: "done", changed: 0 })).toBe("완료");
    expect(promptStatusLabel({ kind: "running" })).toBe("응답 중");
  });
});

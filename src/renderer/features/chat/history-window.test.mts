import { describe, expect, it } from "vitest";
import { MAX_LIVE_TURNS, chatRows, filterPrompts, latestSignalOf, leadingRows, shouldTrim } from "./history-window.mts";

const turns = [{ id: "a" }, { id: "b" }];

describe("chatRows", () => {
  it("숨긴 턴이 없으면 턴만", () => {
    expect(chatRows(turns, null).map((row) => row.key)).toEqual(["a", "b"]);
    expect(chatRows(turns, { before: 0, after: 0, jumped: false })).toHaveLength(2);
  });

  it("앞에 숨긴 턴이 있으면 경계 행 먼저, 턴 index는 그대로", () => {
    const rows = chatRows(turns, { before: 5, after: 0, jumped: false });
    expect(rows[0]).toEqual({ kind: "before", key: "history-before", count: 5 });
    expect(rows[2]).toEqual({ kind: "turn", key: "b", index: 1 });
    expect(leadingRows(rows)).toBe(1);
  });

  it("과거 보기 중이면 뒤 경계 행 (뒤에 남은 턴이 0이어도)", () => {
    const rows = chatRows(turns, { before: 0, after: 0, jumped: true });
    expect(rows.at(-1)).toEqual({ kind: "after", key: "history-after", count: 0 });
    expect(leadingRows(rows)).toBe(0);
  });
});

describe("shouldTrim", () => {
  const base = { turnCount: MAX_LIVE_TURNS + 1, following: true, running: false, jumped: false };

  it("바닥을 따라가는 중 창 크기를 넘으면 줄임", () => {
    expect(shouldTrim(base)).toBe(true);
  });

  it("창 크기 이하·읽는 중·응답 중·과거 보기 중이면 그대로", () => {
    expect(shouldTrim({ ...base, turnCount: MAX_LIVE_TURNS })).toBe(false);
    expect(shouldTrim({ ...base, following: false })).toBe(false);
    expect(shouldTrim({ ...base, running: true })).toBe(false);
    expect(shouldTrim({ ...base, jumped: true })).toBe(false);
  });
});

describe("filterPrompts", () => {
  const prompts = ["로그인 폼 만들어줘", "테스트 추가", "로그인 버그 고쳐"].map((text, turn) => ({
    uuid: `u${turn}`,
    text,
    turn,
  }));

  it("단어를 모두 포함한 프롬프트만, 대소문자 무시", () => {
    expect(filterPrompts(prompts, "로그인 버그", 10).shown.map((prompt) => prompt.uuid)).toEqual(["u2"]);
    expect(filterPrompts([{ uuid: "x", text: "Fix CSS", turn: 0 }], "css", 10).shown).toHaveLength(1);
  });

  it("빈 검색어는 전부, limit을 넘으면 나머지 수", () => {
    expect(filterPrompts(prompts, "", 2)).toMatchObject({ rest: 1 });
    expect(filterPrompts(prompts, "  ", 2).shown).toHaveLength(2);
  });
});

describe("latestSignalOf (목업 05-11 새 응답)", () => {
  const turn = (text: string, done: number, end: boolean) => ({
    items: [1, 2],
    blocks: { b: { text } },
    tools: Object.fromEntries(
      Array.from({ length: 2 }, (_, index) => [`t${index}`, { result: index < done ? {} : null }]),
    ),
    end: end ? {} : null,
  });

  it("글이 늘거나 도구가 끝나거나 턴이 끝나면 바뀜, 그대로면 같음", () => {
    const base = latestSignalOf([turn("안녕", 0, false)]);
    expect(latestSignalOf([turn("안녕", 0, false)])).toBe(base);
    expect(latestSignalOf([turn("안녕하", 0, false)])).not.toBe(base);
    expect(latestSignalOf([turn("안녕", 1, false)])).not.toBe(base);
    expect(latestSignalOf([turn("안녕", 0, true)])).not.toBe(base);
    expect(latestSignalOf([])).toBe("");
  });
});

import { describe, expect, it } from "vitest";
import type { ReplayItem } from "#shared/domain/replay.mts";
import { pageReplay, promptList, promptText, replaySession } from "./replay.mts";
import type { StoredMessage } from "./sessions.mts";

const user = (uuid: string, content: unknown, parent: string | null = null): StoredMessage => ({
  type: "user",
  uuid,
  session_id: "s",
  message: { role: "user", content },
  parent_tool_use_id: parent,
});
const assistant = (uuid: string, messageId: string, block: unknown): StoredMessage => ({
  type: "assistant",
  uuid,
  session_id: "s",
  message: { id: messageId, role: "assistant", content: [block] },
  parent_tool_use_id: null,
});

const summarize = (items: readonly ReplayItem[]) =>
  items.map((item) => (item.kind === "prompt" ? `prompt:${item.text}` : item.event.type));

// JSONL처럼 한 API 메시지(m1)가 블록마다 한 줄
const TRANSCRIPT: readonly StoredMessage[] = [
  user("u1", "로그인 폼 만들어줘"),
  assistant("a1", "m1", { type: "thinking", thinking: "구조 확인" }),
  assistant("a2", "m1", { type: "text", text: "만들겠습니다." }),
  assistant("a3", "m1", {
    type: "tool_use",
    id: "tu1",
    name: "Write",
    input: { file_path: "/p/src/login.ts", content: "x" },
  }),
  user("u2", [{ type: "tool_result", tool_use_id: "tu1", content: "ok" }]),
  assistant("a4", "m2", { type: "text", text: "완료" }),
  user("u3", "<local-command-stdout>hidden</local-command-stdout>"),
  user("u4", [{ type: "text", text: "테스트도" }]),
  assistant("a5", "m3", { type: "text", text: "네" }),
];

describe("replaySession", () => {
  it("프롬프트마다 지난 턴, 턴 끝은 다음 프롬프트·마지막에 닫음", () => {
    expect(summarize(replaySession(TRANSCRIPT, "/p"))).toEqual([
      "prompt:로그인 폼 만들어줘",
      "turn.start",
      "thinking.delta",
      "text.delta",
      "tool.start",
      "tool.result",
      "text.delta",
      "turn.end",
      "prompt:테스트도",
      "turn.start",
      "text.delta",
      "turn.end",
    ]);
  });

  it("같은 메시지의 블록도 id가 겹치지 않고, 턴 id는 past-N, 변경 파일 기록", () => {
    const items = replaySession(TRANSCRIPT, "/p");
    const events = items.flatMap((item) => (item.kind === "event" ? [item.event] : []));
    const blockIds = events.flatMap((event) =>
      event.type === "text.delta" || event.type === "thinking.delta" ? [event.blockId] : [],
    );
    expect(new Set(blockIds).size).toBe(blockIds.length);
    expect(events[0]).toEqual({ type: "turn.start", turnId: "past-1", origin: "user" });
    expect(events.find((event) => event.type === "turn.end")).toMatchObject({
      turnId: "past-1",
      ending: "completed",
      touchedPaths: ["src/login.ts"],
    });
  });

  it("빈 대화·첫 프롬프트 전 메시지는 비움", () => {
    expect(replaySession([], "/p")).toEqual([]);
    expect(replaySession([assistant("a", "m", { type: "text", text: "x" })], "/p")).toEqual([]);
  });
});

describe("promptText", () => {
  it("tool_result·하위 에이전트·내부 메시지는 프롬프트가 아님", () => {
    expect(promptText(user("u", [{ type: "tool_result", tool_use_id: "t", content: "" }]))).toBeNull();
    expect(promptText(user("u", "하위", "tu1"))).toBeNull();
    expect(promptText(user("u", "[Request interrupted by user]"))).toBeNull();
    expect(promptText(user("u", "  안녕  "))).toBe("안녕");
  });

  it("슬래시 명령은 보낸 그대로 /이름 인자", () => {
    const command = (name: string, args: string) =>
      user(
        "u",
        `<command-message>${name}</command-message>\n<command-name>/${name}</command-name>\n<command-args>${args}</command-args>`,
      );
    expect(promptText(command("code-review", "12"))).toBe("/code-review 12");
    expect(promptText(command("compact", ""))).toBe("/compact");
    expect(promptText(user("u", "<command-message>x</command-message>"))).toBeNull();
    expect(promptText(user("u", "<local-command-stdout>ok</local-command-stdout>"))).toBeNull();
  });
});

// 긴 대화를 이어 열 때 줄 수에 선형이어야 함 (줄마다 항목 전체를 복사하면 제곱, 감사 18번)
describe("replaySession 긴 대화", () => {
  it("4만 줄 대화를 빠르게", () => {
    const turns = 400;
    const perTurn = 100;
    const messages = Array.from({ length: turns }, (_, turn) => [
      user(`u${turn}`, `질문 ${turn}`),
      ...Array.from({ length: perTurn }, (_, index) =>
        assistant(`a${turn}-${index}`, `m${turn}-${index}`, { type: "text", text: `답 ${index}` }),
      ),
    ]).flat();
    const started = performance.now();
    const items = replaySession(messages, "/p");
    expect(performance.now() - started).toBeLessThan(1_500);
    expect(items.filter((item) => item.kind === "prompt")).toHaveLength(turns);
    expect(items.filter((item) => item.kind === "event" && item.event.type === "turn.end")).toHaveLength(turns);
    expect(items.at(-1)).toMatchObject({ kind: "event", event: { type: "turn.end", turnId: `past-${turns}` } });
  });
});

// 턴 n개짜리 대화: 프롬프트 uuid는 u0, u1, …
const turnsOf = (count: number): readonly StoredMessage[] =>
  Array.from({ length: count }, (_, index) => [
    user(`u${index}`, `질문 ${index}`),
    assistant(`a${index}`, `m${index}`, { type: "text", text: `답 ${index}` }),
  ]).flat();

const promptsOf = (items: readonly ReplayItem[]): readonly string[] =>
  items.flatMap((item) => (item.kind === "prompt" ? [item.text] : []));

describe("pageReplay", () => {
  const items = replaySession(turnsOf(10), "/p");

  it("프롬프트 항목에 JSONL uuid를 실음", () => {
    expect(items.find((item) => item.kind === "prompt")).toEqual({ kind: "prompt", text: "질문 0", uuid: "u0" });
  });

  it("범위를 생략하면 전체", () => {
    const page = pageReplay(items);
    expect(page.items).toEqual(items);
    expect(page).toMatchObject({ before: 0, after: 0, total: 10, firstPrompt: "질문 0" });
  });

  it("마지막 N턴: 앞에 남은 턴 수와 첫 프롬프트", () => {
    const page = pageReplay(items, { last: 3 });
    expect(promptsOf(page.items)).toEqual(["질문 7", "질문 8", "질문 9"]);
    expect(page).toMatchObject({ before: 7, after: 0, total: 10, firstPrompt: "질문 0" });
    // 턴 끝 이벤트까지 포함
    expect(page.items.at(-1)).toMatchObject({ kind: "event", event: { type: "turn.end" } });
  });

  it("기준 턴 앞 N턴 (앞이 모자라면 처음부터)", () => {
    expect(promptsOf(pageReplay(items, { before: "u5", limit: 2 }).items)).toEqual(["질문 3", "질문 4"]);
    const head = pageReplay(items, { before: "u2", limit: 5 });
    expect(promptsOf(head.items)).toEqual(["질문 0", "질문 1"]);
    expect(head).toMatchObject({ before: 0, after: 8 });
  });

  it("기준 턴 주변 N턴 (끝에 붙으면 범위를 안쪽으로)", () => {
    expect(promptsOf(pageReplay(items, { around: "u5", limit: 4 }).items)).toEqual([
      "질문 3",
      "질문 4",
      "질문 5",
      "질문 6",
    ]);
    const tail = pageReplay(items, { around: "u9", limit: 4 });
    expect(promptsOf(tail.items)).toEqual(["질문 6", "질문 7", "질문 8", "질문 9"]);
    expect(tail).toMatchObject({ before: 6, after: 0 });
  });

  it("기준 턴을 못 찾으면 빈 항목", () => {
    expect(pageReplay(items, { before: "missing", limit: 3 }).items).toEqual([]);
  });

  it("숨김 프롬프트가 끼어도 uuid 기준으로 정확", () => {
    const mixed = replaySession(TRANSCRIPT, "/p");
    expect(promptsOf(pageReplay(mixed, { before: "u4", limit: 5 }).items)).toEqual(["로그인 폼 만들어줘"]);
  });
});

describe("promptList", () => {
  it("화면에 보이는 프롬프트만 순번과 함께", () => {
    expect(promptList(TRANSCRIPT)).toEqual([
      { uuid: "u1", text: "로그인 폼 만들어줘", turn: 0 },
      { uuid: "u4", text: "테스트도", turn: 1 },
    ]);
  });

  it("긴 프롬프트는 앞부분만", () => {
    expect(promptList([user("u1", "가".repeat(500))])[0]?.text).toHaveLength(120);
  });
});

describe("대화 압축 요약 (다시 열기)", () => {
  it("CLI가 사용자 메시지로 남긴 압축 요약은 말풍선이 아니라 압축 구분선 (토큰 수 모름)", () => {
    const summary = user(
      "s",
      "This session is being continued from a previous conversation that ran out of context. ...",
    );
    expect(promptText(summary)).toBeNull();
    const items = replaySession(
      [user("u1", "첫 질문"), assistant("a1", "m1", { type: "text", text: "답" }), summary, user("u2", "다음 질문")],
      "/p",
    );
    const prompts = items.flatMap((item) => (item.kind === "prompt" ? [item.text] : []));
    expect(prompts).toEqual(["첫 질문", "다음 질문"]);
    expect(items).toContainEqual({
      kind: "event",
      event: { type: "context.compacted", trigger: "auto", preTokens: null, postTokens: null },
    });
  });
});

import { describe, expect, it } from "vitest";
import {
  aggregateHabits,
  aiShareOf,
  committedIn,
  habitEventsOf,
  weekStartOf,
  weekStartsOf,
  weeklySharesOf,
} from "./usage-habits.mts";

const T = "2026-11-10T03:00:00.000Z";
const assistant = (blocks: unknown[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({ type: "assistant", cwd: "/p", timestamp: T, message: { id: "m", content: blocks }, ...extra });
const user = (content: unknown, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ type: "user", cwd: "/p", timestamp: T, message: { content }, ...extra });
const use = (id: string, name: string, input: Record<string, unknown>) => ({ type: "tool_use", id, name, input });

describe("habitEventsOf (HB-02)", () => {
  it("Write는 내용 줄, Edit은 new − old 줄(0 미만은 0), MultiEdit은 합", () => {
    const text = [
      assistant([use("w", "Write", { content: "a\n// TODO(human): x\nc" })]),
      assistant([use("e", "Edit", { old_string: "a", new_string: "a\nb\nc" })]),
      assistant([use("s", "Edit", { old_string: "a\nb", new_string: "a" })]),
      assistant([
        use("me", "MultiEdit", {
          edits: [
            { old_string: "x", new_string: "x\ny" },
            { old_string: "z", new_string: "z\n// TODO(human) 채우기" },
          ],
        }),
      ]),
      assistant([use("r", "Read", { file_path: "a" })]),
    ].join("\n");
    expect(habitEventsOf(text).map((event) => event.aiLines)).toEqual([3, 2, 0, 2]);
  });

  it("실패한 도구는 빼고, 같은 tool_use id는 한 번만, 서브에이전트 편집도 셈", () => {
    const text = [
      assistant([use("bad", "Write", { content: "a" })]),
      user([{ type: "tool_result", tool_use_id: "bad", is_error: true }]),
      assistant([use("dup", "Write", { content: "a" })]),
      assistant([use("dup", "Write", { content: "a" })]),
      assistant([use("side", "Write", { content: "a\nb" })], { isSidechain: true }),
    ].join("\n");
    expect(habitEventsOf(text).map((event) => event.aiLines)).toEqual([1, 2]);
  });

  it("'변경 설명 요청'으로 시작한 사용자 메시지만 설명 요청으로 셈 (서브에이전트 프롬프트 제외)", () => {
    const text = [
      user("변경 설명 요청\n아래 파일은…"),
      user([{ type: "text", text: "  변경 설명 요청\n- a" }]),
      user("변경 설명해줘"),
      user("변경 설명 요청", { isSidechain: true }),
      "not json",
    ].join("\n");
    expect(habitEventsOf(text).map((event) => event.explains)).toEqual([1, 1]);
  });
});

describe("weekStartOf · weekStartsOf", () => {
  it("월요일 0시(로컬) 시작, 이번 주를 끝으로 8주", () => {
    const wed = new Date(2026, 10, 11, 15).getTime();
    expect(weekStartOf(wed)).toBe(new Date(2026, 10, 9).getTime());
    expect(weekStartOf(new Date(2026, 10, 15, 23).getTime())).toBe(new Date(2026, 10, 9).getTime());
    const weeks = weekStartsOf(wed);
    expect(weeks).toHaveLength(8);
    expect(weeks.at(-1)).toBe(new Date(2026, 10, 9).getTime());
    expect(weeks[0]).toBe(new Date(2026, 8, 21).getTime());
  });
});

describe("aggregateHabits (HB-01)", () => {
  const now = new Date(2026, 10, 11, 12).getTime();
  const day = 86_400_000;
  const event = (at: number, cwd: string, aiLines: number) => ({ at, cwd, aiLines, explains: 1 });

  it("기간 합계는 프로젝트·기간 필터, 주별은 기간과 무관하게 8주", () => {
    const events = [event(now, "/a", 10), event(now - 3 * day, "/b", 5), event(now - 20 * day, "/a", 7)];
    const report = aggregateHabits(events, { days: 7, now, cwd: "/a" });
    expect(report.aiLines).toBe(10);
    expect(report.explains).toBe(1);
    expect(report.weeks).toHaveLength(8);
    expect(report.weeks.reduce((total, week) => total + week.aiLines, 0)).toBe(17);
    expect(aggregateHabits(events, { days: 7, now }).aiLines).toBe(15);
  });
});

describe("aiShareOf", () => {
  it("0~1로 자르고 분모 0이면 null", () => {
    expect(aiShareOf(50, 100)).toBe(0.5);
    expect(aiShareOf(300, 100)).toBe(1);
    expect(aiShareOf(5, 0)).toBeNull();
  });
});

describe("committedIn · weeklySharesOf", () => {
  it("구간 안 커밋 줄 합, 주별 비중은 분모 0이면 null", () => {
    const weeks = [
      { start: 0, aiLines: 5, explains: 0 },
      { start: 100, aiLines: 9, explains: 0 },
    ];
    const commits = [
      { at: 10, added: 10 },
      { at: 50, added: 10 },
    ];
    expect(committedIn(commits, 0, 100)).toBe(20);
    expect(committedIn(commits, 20)).toBe(10);
    expect(weeklySharesOf(weeks, commits)).toEqual([0.25, null]);
  });
});

import { describe, expect, it } from "vitest";
import { draftPlan, parseDraft } from "./plan-draft.mts";

describe("parseDraft", () => {
  it("코드 블록으로 감싼 JSON을 읽는다", () => {
    expect(parseDraft('```json\n{"steps":["절차 조사","구현"],"decisions":["커밋 금지"]}\n```')).toEqual({
      steps: ["절차 조사", "구현"],
      decisions: ["커밋 금지"],
    });
  });
  it("형식이 틀리면 빈 초안", () => {
    expect(parseDraft("모르겠어요")).toEqual({ steps: [], decisions: [] });
  });
  it("단계는 7개까지만 남긴다", () => {
    const text = `{"steps":${JSON.stringify(Array.from({ length: 9 }, (_, i) => `s${i}`))},"decisions":[]}`;
    expect(parseDraft(text).steps).toHaveLength(7);
  });
  it("공백 문자열은 버리고 길이를 자른다", () => {
    const out = parseDraft(JSON.stringify({ steps: [" a ", "  ", "x".repeat(100)], decisions: ["y".repeat(300)] }));
    expect(out.steps).toEqual(["a", "x".repeat(80)]);
    expect(out.decisions[0]).toHaveLength(200);
  });
});

// 메시지 하나를 내는 비동기 이터러블
const streamOf = (msg: unknown) => ({
  [Symbol.asyncIterator]: () => {
    const it = [msg][Symbol.iterator]();
    return { next: async () => it.next() };
  },
});

describe("draftPlan", () => {
  const input = { cwd: "/tmp", goal: "로그인 추가" };
  it("결과 텍스트를 초안으로 바꾼다", async () => {
    const query = () => streamOf({ type: "result", result: '{"steps":["a"],"decisions":[]}' });
    expect(await draftPlan(input, { query: query as never })).toEqual({ steps: ["a"], decisions: [] });
  });
  it("호출이 던지면 빈 초안", async () => {
    const query = () => {
      throw new Error("boom");
    };
    expect(await draftPlan(input, { query: query as never })).toEqual({ steps: [], decisions: [] });
  });
  it("structured_output을 같은 규칙으로 다듬어 쓴다", async () => {
    const query = () => streamOf({ type: "result", structured_output: { steps: [" a ", "", "b"], decisions: ["c"] } });
    expect(await draftPlan(input, { query: query as never })).toEqual({ steps: ["a", "b"], decisions: ["c"] });
  });
  it("결과 메시지가 없으면 빈 초안", async () => {
    const query = () => streamOf({ type: "assistant" });
    expect(await draftPlan(input, { query: query as never })).toEqual({ steps: [], decisions: [] });
  });
});

import { describe, expect, it } from "vitest";
import { type SentMessages, claimMessages, noSentMessages, recordSent } from "./sent-messages.mts";

const init = (...ids: readonly string[]) => ({
  type: "system",
  subtype: "init",
  ...(ids.length > 0 ? { user_message_uuids: ids } : {}),
});
const result = (...ids: readonly string[]) => ({ type: "result", user_message_uuids: ids });
const life = (id: string, state: string) => ({ type: "command_lifecycle", command_uuid: id, state });
const sent = (...ids: readonly string[]): SentMessages =>
  ids.reduce((acc, id) => recordSent(acc, id, { text: id }), noSentMessages);

// 메시지마다 그때 가져간 id
const claims = (start: SentMessages, messages: readonly object[]) =>
  messages.reduce<{ sent: SentMessages; ids: readonly (readonly string[])[] }>(
    (acc, message) => {
      const claimed = claimMessages(acc.sent, message);
      return { sent: claimed.sent, ids: [...acc.ids, claimed.ids] };
    },
    { sent: start, ids: [] },
  );
const waitingIds = (state: SentMessages) => state.waiting.map((message) => message.id);

describe("claimMessages", () => {
  it("시작 알림을 받은 메시지는 바로 다음에 열리는 턴의 것 (끝난 앞 턴이 아님)", () => {
    const { ids, sent: rest } = claims(sent("a", "b"), [
      life("a", "started"),
      init(),
      result(),
      life("b", "started"),
      init(),
    ]);
    expect(ids).toEqual([[], ["a"], [], [], ["b"]]);
    expect(rest.waiting).toEqual([]);
  });

  it("알림은 왔지만 시작하지 않은 메시지는 먼저 열린 자동 턴이 가져가지 않음", () => {
    const { ids } = claims(sent("a"), [life("a", "queued"), init(), result(), life("a", "started"), init("a")]);
    expect(ids).toEqual([[], [], [], [], ["a"]]);
  });

  it("턴이 열려 있을 때 시작하면 그 자리에서 가져감, 뒤의 id 목록은 다시 세지 않음", () => {
    const { ids } = claims(sent("a", "b"), [init("a"), life("b", "started"), result("a", "b")]);
    expect(ids).toEqual([["a"], ["b"], []]);
  });

  it("함께 시작한 메시지는 한 턴이 순서대로 가져감", () => {
    const { ids } = claims(sent("a", "b", "c"), [life("a", "started"), life("b", "started"), init("a", "b")]);
    expect(ids.at(-1)).toEqual(["a", "b"]);
  });

  it("알림이 없으면 턴에 붙은 id로, 보낸 순서와 달라도 맞춤", () => {
    const { ids, sent: rest } = claims(sent("b", "c"), [init("c")]);
    expect(ids).toEqual([["c"]]);
    expect(waitingIds(rest)).toEqual(["b"]);
    expect(claimMessages(sent("a"), { ...init(), user_message_uuid: "a" }).ids).toEqual(["a"]);
  });

  it("id를 전혀 주지 않는 CLI는 보낸 순서대로 하나씩", () => {
    const { ids } = claims(sent("a", "b"), [init(), { type: "result" }, init(), { type: "result" }, init()]);
    expect(ids).toEqual([["a"], [], ["b"], [], []]);
  });

  it("앱이 보내지 않은 id(예약 등)로 열린 턴은 아무것도 가져가지 않음", () => {
    expect(claims(sent("a"), [life("cron", "started"), init("cron")]).ids).toEqual([[], []]);
  });

  it("시작 알림만 받고 턴이 열리기 전이면 아직 기다리는 메시지 (CLI가 죽으면 다시 보내야 함)", () => {
    const claimed = claimMessages(sent("a"), life("a", "started"));
    expect(claimed.sent.waiting).toEqual([{ id: "a", message: { text: "a" } }]);
  });
});

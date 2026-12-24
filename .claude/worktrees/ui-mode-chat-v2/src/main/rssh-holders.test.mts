import { describe, expect, it } from "vitest";
import { holderKey, withHolder, withoutHolders } from "./rssh-holders.mts";

describe("리버스 SSH 연결을 쓰는 대화", () => {
  const holders = withHolder(
    withHolder(withHolder(new Map(), "SK", holderKey(1, "main")), "SK", holderKey(1, "main#2")),
    "KT",
    holderKey(2, "main"),
  );

  it("같은 서버를 쓰는 대화가 남아 있으면 닫지 않음", () => {
    const after = withoutHolders(holders, (key) => key === holderKey(1, "main"));
    expect(after.emptied).toEqual([]);
    expect([...(after.holders.get("SK") ?? [])]).toEqual(["1:main#2"]);
  });

  it("마지막 대화가 빠지면 그 서버만 닫음, 창을 닫으면 그 창의 대화 모두", () => {
    expect(withoutHolders(holders, (key) => key.startsWith("1:")).emptied).toEqual(["SK"]);
    expect(withoutHolders(holders, (key) => key.startsWith("2:")).emptied).toEqual(["KT"]);
  });

  it("쓰지 않던 대화를 빼도 아무것도 닫지 않음 (탭 닫기·새 대화가 겹쳐 두 번 와도)", () =>
    expect(withoutHolders(holders, (key) => key === holderKey(9, "x")).emptied).toEqual([]));
});

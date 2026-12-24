import { describe, expect, it } from "vitest";
import { ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import { replySettled, systemPromptAppendOf, unsentDraftOf, unsentTextOf } from "./use-chat-controller.mts";

describe("replySettled", () => {
  it("성공이나 이미 끝난 요청이면 카드를 접고, 전달 실패면 남김", () => {
    expect(replySettled(ok({}))).toBe(true);
    expect(replySettled(err(ipcError("INVALID_INPUT", "이미 끝난 승인 요청입니다.")))).toBe(true);
    expect(replySettled(err(ipcError("HOST_UNAVAILABLE", "시간 초과")))).toBe(false);
    expect(replySettled(undefined)).toBe(false);
  });
});

describe("systemPromptAppendOf", () => {
  const host = { alias: "box", jump: "jump.example.com", port: 2222, user: "root" } as Parameters<
    typeof systemPromptAppendOf
  >[1];
  it("둘 다 없으면 undefined, 사용자 설정만 있으면 그 글, 둘 다 있으면 설정이 먼저", () => {
    expect(systemPromptAppendOf("  ", null)).toBeUndefined();
    expect(systemPromptAppendOf(" 한국어로 답하세요 ", null)).toBe("한국어로 답하세요");
    const both = systemPromptAppendOf("한국어로 답하세요", host) ?? "";
    expect(both.startsWith("한국어로 답하세요\n\n# 리버스 SSH 대상 서버")).toBe(true);
  });
});

describe("unsentDraftOf", () => {
  const failed = err(ipcError("HOST_UNAVAILABLE", "시간 초과"));
  it("대화 시작 실패·보내기 실패면 쓴 글을 돌려줌", () => {
    expect(unsentDraftOf(" 안녕 ", { linked: true, ready: false, sent: null })).toBe("안녕");
    expect(unsentDraftOf("안녕", { linked: true, ready: true, sent: failed })).toBe("안녕");
  });
  it("보냄·연결 대기(로그인 카드가 들고 있음)·빈 글이면 돌려주지 않음", () => {
    expect(unsentDraftOf("안녕", { linked: true, ready: true, sent: ok({ messageId: "m" }) })).toBeNull();
    expect(unsentDraftOf("안녕", { linked: false, ready: false, sent: null })).toBeNull();
    expect(unsentDraftOf("  ", { linked: true, ready: false, sent: null })).toBeNull();
  });
});

describe("unsentTextOf", () => {
  it("시작하지 않은 메시지의 글을 보낸 순서로, 글 없는 첨부 메시지는 뺌", () => {
    const queued = ["하나", "", "둘"].map((text) => ({ text, attachments: [] }));
    expect(unsentTextOf(queued)).toBe("하나\n\n둘");
    expect(unsentTextOf([])).toBe("");
  });
});

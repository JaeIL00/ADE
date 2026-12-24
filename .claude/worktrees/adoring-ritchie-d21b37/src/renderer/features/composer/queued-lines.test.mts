import { describe, expect, it } from "vitest";
import { buildPrRequest } from "#shared/domain/pr-request.mts";
import type { QueuedMessage } from "../../stores/chat.mts";
import { queuedLine, queuedSummary } from "./queued-lines.mts";

const message = (text: string, attachments = 0): QueuedMessage => ({
  text,
  attachments: Array.from({ length: attachments }, (_, index) => ({
    kind: "file" as const,
    name: `a${index}.txt`,
  })) as unknown as QueuedMessage["attachments"],
});

describe("queuedSummary", () => {
  it("하나면 개수 없이, 여럿이면 보낸 순서대로 개수와 함께", () => {
    expect(queuedSummary([message("첫째")])).toEqual({ label: "대기 중", lines: ["첫째"], hidden: 0 });
    expect(queuedSummary([message("첫째"), message("둘째")])).toEqual({
      label: "대기 중 2개",
      lines: ["첫째", "둘째"],
      hidden: 0,
    });
  });

  it("세션 시작 전이면 대기가 아니라 준비 중", () => {
    expect(queuedSummary([message("첫째"), message("둘째")], true).label).toBe("세션 준비 중");
  });

  it("3개까지 보이고 나머지는 숨긴 수로", () => {
    const summary = queuedSummary(["a", "b", "c", "d", "e"].map((text) => message(text)));
    expect(summary.lines).toEqual(["a", "b", "c"]);
    expect(summary.hidden).toBe(2);
  });
});

describe("queuedLine", () => {
  it("줄바꿈은 공백으로, 글 없이 첨부만 보냈으면 첨부 수", () => {
    expect(queuedLine(message("  고쳐 줘\n\n그리고 테스트도  "))).toBe("고쳐 줘 그리고 테스트도");
    expect(queuedLine(message("", 2))).toBe("첨부 2개");
  });

  it("Git 패널의 PR 요청은 구조화 글 대신 무엇을 요청했는지", () => {
    const request = {
      host: { kind: "github", hostname: "github.com", owner: "o", repo: "r" },
      tool: "gh",
      base: "main",
      head: "feat/login",
      draft: false,
      assignMe: true,
      template: null,
      commits: [],
      diffStat: [],
      rules: null,
    } as const;
    expect(queuedLine(message(buildPrRequest({ ...request, mode: { kind: "create" } })))).toBe(
      "PR 만들기 요청 · feat/login → main",
    );
    expect(queuedLine(message(buildPrRequest({ ...request, mode: { kind: "edit", number: 7, url: "u" } })))).toBe(
      "PR #7 수정 요청 · feat/login → main",
    );
  });
});

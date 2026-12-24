import { describe, expect, it } from "vitest";
import type { TurnId } from "#shared/domain/brand.mts";
import type { ChatTurn } from "../../stores/chat.mts";
import { sentFilePaths } from "./sent-files.mts";

const turnOf = (text: string | null, paths: readonly string[] = [], compacted = false): ChatTurn => ({
  id: "t" as TurnId,
  origin: "user",
  userText: text,
  userAttachments: paths.map((path) => ({ kind: "project", id: path, name: path, path })),
  userMessageId: null,
  sourceId: null,
  items: compacted ? [{ kind: "compact", id: "c", trigger: "auto", preTokens: null, postTokens: null }] : [],
  blocks: {},
  tools: {},
  pendingThinkingTokens: null,
  end: null,
});

describe("sentFilePaths", () => {
  it("보낸 첨부·본문 @경로·대기 중 메시지의 파일, 폴더 참조는 뺌", () => {
    const sent = sentFilePaths(
      [turnOf("봐줘", ["src/a.ts", "src/lib/"]), turnOf("@src/b.ts 고쳐")],
      [{ text: "이것도", attachments: [{ kind: "project", id: "c", name: "c.ts", path: "src/c.ts" }] }],
    );
    expect([...sent].sort()).toEqual(["src/a.ts", "src/b.ts", "src/c.ts"]);
  });

  it("응답 중에 보낸 메시지의 파일도 셈함", () => {
    const message = { kind: "message" as const, id: "m2", text: "@src/d.ts 도", attachments: [] };
    expect([...sentFilePaths([{ ...turnOf("봐줘"), items: [message] }], [])]).toEqual(["src/d.ts"]);
  });

  it("대화를 요약한 턴까지는 셈하지 않음 (요약 뒤엔 Claude 맥락에 없음)", () => {
    const sent = sentFilePaths(
      [turnOf("봐줘", ["src/a.ts"]), turnOf("계속", ["src/b.ts"], true), turnOf("다음", ["src/c.ts"])],
      [],
    );
    expect([...sent]).toEqual(["src/c.ts"]);
  });
});

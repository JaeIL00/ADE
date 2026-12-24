import { describe, expect, it } from "vitest";
import type { BlockId, ToolUseId } from "#shared/domain/brand.mts";
import { turnText } from "./turn-text.mts";

const b = (id: string) => id as BlockId;

describe("응답 본문 복사", () => {
  it("텍스트 블록만 순서대로, 생각·도구·빈 블록은 뺌", () => {
    expect(
      turnText({
        items: [
          { kind: "block", id: b("t0") },
          { kind: "block", id: b("a") },
          { kind: "tool", id: "tu" as ToolUseId },
          { kind: "block", id: b("e") },
          { kind: "block", id: b("c") },
        ],
        blocks: {
          t0: { id: b("t0"), kind: "thinking", text: "속으로 생각" },
          a: { id: b("a"), kind: "text", text: "먼저 읽습니다.\n" },
          e: { id: b("e"), kind: "text", text: "  " },
          c: { id: b("c"), kind: "text", text: "## 정리\n- 완료" },
        },
      }),
    ).toBe("먼저 읽습니다.\n\n## 정리\n- 완료");
  });
});

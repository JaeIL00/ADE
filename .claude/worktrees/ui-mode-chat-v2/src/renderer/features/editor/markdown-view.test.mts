import { describe, expect, it } from "vitest";
import { effectiveView, nextView } from "./MarkdownPreview.tsx";
import { blockAt, blockStartLines, splitMarkdownBlocks } from "../chat/markdown-blocks.mts";

describe("마크다운 보기 방식 (목업 04-07)", () => {
  it("고르지 않았으면 미리보기, 좁으면 분할을 소스로", () => {
    expect(effectiveView(undefined, true)).toBe("preview");
    expect(effectiveView(undefined, false)).toBe("preview");
    expect(effectiveView("split", false)).toBe("source");
    expect(effectiveView("preview", false)).toBe("preview");
  });

  it("⌘⇧V: 넓으면 소스 → 분할 → 미리보기 → 소스, 좁으면 소스 ↔ 미리보기", () => {
    expect(["source", "split", "preview"].map((view) => nextView(view as never, true))).toEqual([
      "split",
      "preview",
      "source",
    ]);
    expect(nextView("source", false)).toBe("preview");
    expect(nextView("preview", false)).toBe("source");
  });

  it("블록마다 원문 시작 줄 (빈 줄·코드 펜스 포함)", () => {
    const text = "# 제목\n\n문단\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```\n\n## 끝";
    expect(blockStartLines(text, splitMarkdownBlocks(text))).toEqual([1, 3, 5, 11]);
  });

  it("블록 편집 범위: 시작 줄의 블록과 앞뒤 원문, 블록 시작이 아닌 줄은 null", () => {
    const text = "# 제목\n\n첫 줄\n둘째 줄\n\n## 끝";
    expect(blockAt(text, 3)).toEqual({
      start: 3,
      count: 2,
      source: "첫 줄\n둘째 줄",
      before: "# 제목\n",
      after: "\n## 끝",
    });
    expect(blockAt(text, 2)).toBeNull();
  });
});

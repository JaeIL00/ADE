import { describe, expect, it } from "vitest";
import { splitMarkdownBlocks } from "./markdown-blocks.mts";

describe("splitMarkdownBlocks", () => {
  it("빈 줄로 나누고 연속 빈 줄은 하나로", () => {
    expect(splitMarkdownBlocks("# 제목\n\n문단 1\n문단 1 이어짐\n\n\n- a\n- b")).toEqual([
      "# 제목",
      "문단 1\n문단 1 이어짐",
      "- a\n- b",
    ]);
  });

  it("코드 펜스 안의 빈 줄은 나누지 않음", () => {
    const text = "설명\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```\n\n끝";
    expect(splitMarkdownBlocks(text)).toEqual(["설명", "```ts\nconst a = 1;\n\nconst b = 2;\n```", "끝"]);
  });

  it("닫히지 않은 펜스(스트리밍 중)는 마지막 블록에 모두 남음", () => {
    expect(splitMarkdownBlocks("앞\n\n```js\nlet x;\n\nlet y")).toEqual(["앞", "```js\nlet x;\n\nlet y"]);
  });

  it("~~~ 펜스와 더 긴 백틱 펜스", () => {
    expect(splitMarkdownBlocks("~~~\na\n\nb\n~~~\n\nc")).toEqual(["~~~\na\n\nb\n~~~", "c"]);
    expect(splitMarkdownBlocks("````\n```\n\n```\n````\n\nz")).toEqual(["````\n```\n\n```\n````", "z"]);
  });

  it("앞 블록은 텍스트가 늘어나도 그대로 (캐시 가능)", () => {
    const before = splitMarkdownBlocks("첫 문단\n\n두 번째");
    const after = splitMarkdownBlocks("첫 문단\n\n두 번째 문단이 길어짐");
    expect(after[0]).toBe(before[0]);
  });

  it("빈 문자열", () => {
    expect(splitMarkdownBlocks("")).toEqual([]);
  });

  // 스트리밍 중 매 프레임 다시 나누므로 줄 수에 선형이어야 함 (줄마다 누적 배열을 복사하면 수만 줄에서 초 단위)
  it("수만 줄 코드 펜스도 한 블록으로 빠르게", () => {
    const body = Array.from({ length: 60_000 }, (_, index) => `line ${index}`).join("\n");
    const started = performance.now();
    const blocks = splitMarkdownBlocks(`앞 문단\n\n\`\`\`ts\n${body}\n\`\`\`\n\n뒤 문단`);
    expect(blocks).toHaveLength(3);
    expect(blocks[1]?.split("\n")).toHaveLength(60_002);
    expect(performance.now() - started).toBeLessThan(500);
  });
});

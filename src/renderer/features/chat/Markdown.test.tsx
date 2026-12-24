import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "./Markdown.tsx";

describe("Markdown", () => {
  it("ade-step 블록은 원문 JSON 대신 한 줄 안내", () => {
    const html = renderToStaticMarkup(
      <Markdown text={'끝났어요.\n\n```ade-step\n{"done":true,"summary":"한 줄"}\n```'} />,
    );
    expect(html).toContain("계획표에 제안을 남겼어요");
    expect(html).not.toContain("summary");
  });
});

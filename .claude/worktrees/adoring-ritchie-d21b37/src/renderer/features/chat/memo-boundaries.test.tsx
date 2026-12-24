import { describe, expect, it } from "vitest";
import { DiffPreview } from "./DiffPreview.tsx";
import { Markdown } from "./Markdown.tsx";
import { ThinkingBlock } from "./ThinkingBlock.tsx";
import { ToolCard } from "./ToolCard.tsx";

const MEMO = Symbol.for("react.memo");
const typeOf = (component: unknown): unknown => (component as { readonly $$typeof?: unknown }).$$typeof;

// 스트리밍 중인 턴은 프레임마다 다시 그려짐: 안 바뀐 본문·도구 카드까지 다시 계산하지 않도록 경계를 둠 (감사 2번)
describe("스트리밍 턴 안의 메모 경계", () => {
  it.each([
    ["Markdown", Markdown],
    ["ToolCard", ToolCard],
    ["ThinkingBlock", ThinkingBlock],
    ["DiffPreview", DiffPreview],
  ])("%s는 props가 같으면 다시 그리지 않음", (_name, component) => {
    expect(typeOf(component)).toBe(MEMO);
  });
});

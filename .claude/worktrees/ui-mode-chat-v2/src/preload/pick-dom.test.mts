import { describe, expect, it } from "vitest";
import { PickMessageSchema, PickedElementSchema, type Rect } from "#shared/domain/preview.mts";
import { type PickNode, elementsInRect, labelOf, pickedOf, stepFrom } from "./pick-dom.mts";

type FakeNode = PickNode & { parentElement: FakeNode | null; readonly children: FakeNode[] };

type FakeAttrs = {
  readonly class?: readonly string[];
  readonly text?: string;
  readonly rect?: Rect;
  readonly [name: string]: unknown;
};

const ZERO: Rect = { x: 0, y: 0, width: 0, height: 0 };

// PickNode 가짜 트리 도우미: 자식의 parentElement를 이어 줌
const node = (tagName: string, attrs: FakeAttrs = {}, children: FakeNode[] = []): FakeNode => {
  const self: FakeNode = {
    tagName,
    classList: attrs.class ?? [],
    textContent: attrs.text ?? children.map((child) => child.textContent ?? "").join(""),
    parentElement: null,
    children,
    getAttribute: (name) => (typeof attrs[name] === "string" ? (attrs[name] as string) : null),
    getBoundingClientRect: () => attrs.rect ?? ZERO,
  };
  children.forEach((child) => (child.parentElement = self));
  return self;
};

const rect = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height });

describe("pickedOf", () => {
  it("태그·class·텍스트·경로·소스·사각형", () => {
    const button = node("BUTTON", {
      class: ["primary", "big"],
      "data-insp-path": "src/LoginForm.tsx:42:7",
      text: "  로그인 \n 하기 ",
      rect: rect(10, 20, 80, 30),
    });
    node("MAIN", {}, [node("FORM", {}, [button])]);
    const picked = pickedOf(button);
    expect(picked).toEqual({
      tag: "button",
      classes: ["primary", "big"],
      text: "로그인 하기",
      path: "main > form > button",
      source: "src/LoginForm.tsx:42:7",
      rect: { x: 10, y: 20, width: 80, height: 30 },
    });
    expect(PickedElementSchema.safeParse(picked).success).toBe(true);
  });

  it("class 5개·텍스트 80자·경로 5단계로 자르고, 소스는 data-ade-src로 대체", () => {
    const leaf = node("SPAN", {
      class: ["a", "b", "c", "d", "e", "f"],
      text: "가".repeat(200),
      "data-ade-src": "x.tsx:1:1",
    });
    node("HTML", {}, [node("BODY", {}, [node("DIV", {}, [node("MAIN", {}, [node("SECTION", {}, [leaf])])])])]);
    const picked = pickedOf(leaf);
    expect(picked.classes).toHaveLength(5);
    expect(picked.text).toHaveLength(80);
    expect(picked.path).toBe("body > div > main > section > span");
    expect(picked.source).toBe("x.tsx:1:1");
    expect(PickedElementSchema.safeParse(picked).success).toBe(true);
  });

  it("소스 속성이 없으면 null", () => {
    expect(pickedOf(node("DIV")).source).toBeNull();
  });
});

describe("labelOf", () => {
  it("태그.첫 class · 파일:줄", () => {
    expect(labelOf(node("BUTTON", { class: ["primary"], "data-insp-path": "src/LoginForm.tsx:42:7" }))).toBe(
      "button.primary · LoginForm.tsx:42",
    );
    expect(labelOf(node("DIV"))).toBe("div");
  });
});

describe("elementsInRect", () => {
  const button = node("BUTTON", { rect: rect(10, 10, 50, 20) });
  const hidden = node("INPUT", { rect: ZERO });
  const tree = node("MAIN", { rect: rect(0, 0, 500, 500) }, [
    node("FORM", { rect: rect(0, 0, 200, 100) }, [button, hidden]),
    node("P", { rect: rect(0, 200, 100, 20) }),
  ]);

  it("부모·자식이 함께 걸리면 자식만", () => {
    expect(elementsInRect(tree, button.getBoundingClientRect()).map((e) => e.tag)).toEqual(["button"]);
  });

  it("여러 요소, 숨은 요소 제외", () => {
    expect(elementsInRect(tree, rect(0, 0, 500, 500)).map((e) => e.tag)).toEqual(["button", "p"]);
  });

  it("아무것도 안 걸리면 빈 목록", () => {
    expect(elementsInRect(tree, rect(600, 600, 10, 10))).toEqual([]);
  });

  it("최대 10개, area 메시지 스키마 통과", () => {
    const many = node(
      "UL",
      { rect: rect(0, 0, 100, 1000) },
      Array.from({ length: 15 }, (_, i) => node("LI", { rect: rect(0, i * 20, 100, 20) })),
    );
    const big = rect(0, 0, 1000, 1000);
    const elements = elementsInRect(many, big);
    expect(elements).toHaveLength(10);
    expect(PickMessageSchema.safeParse({ kind: "area", rect: big, elements }).success).toBe(true);
  });
});

describe("stepFrom", () => {
  const a = node("A");
  const b = node("B", {}, [node("I")]);
  const c = node("C");
  const parent = node("DIV", {}, [a, b, c]);

  it("↑ 부모, ↓ 첫 자식, ←→ 형제", () => {
    expect(stepFrom(b, "ArrowUp")).toBe(parent);
    expect(stepFrom(b, "ArrowDown")?.tagName).toBe("I");
    expect(stepFrom(b, "ArrowLeft")).toBe(a);
    expect(stepFrom(b, "ArrowRight")).toBe(c);
  });

  it("갈 곳이 없거나 다른 키면 null", () => {
    expect(stepFrom(a, "ArrowLeft")).toBeNull();
    expect(stepFrom(c, "ArrowRight")).toBeNull();
    expect(stepFrom(a, "ArrowDown")).toBeNull();
    expect(stepFrom(parent, "ArrowUp")).toBeNull();
    expect(stepFrom(b, "Enter")).toBeNull();
  });
});

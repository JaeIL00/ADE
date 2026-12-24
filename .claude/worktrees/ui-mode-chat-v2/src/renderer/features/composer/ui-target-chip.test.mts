import { describe, expect, it } from "vitest";
import type { Attachment } from "#shared/domain/attachment.mts";
import { uiTargetNumberOf } from "./ui-target-chip.mts";

const FILE: Attachment = { kind: "project", id: "file", name: "a.mts", path: "src/a.mts" };
const IMG: Attachment = { kind: "image", id: "img", name: "img.png", mediaType: "image/png", data: "I", size: 1 };
const uiTarget = (id: string): Attachment => ({
  kind: "uiTarget",
  id,
  name: "<button>",
  target: {
    url: "http://localhost:5173/login",
    viewport: { width: 1280, height: 800 },
    pick: {
      kind: "element",
      element: {
        tag: "button",
        classes: [],
        text: "",
        path: "main > button",
        source: null,
        rect: { x: 0, y: 0, width: 1, height: 1 },
      },
    },
    note: "",
    screenshot: false,
  },
  image: null,
});
const A = uiTarget("a");
const B = uiTarget("b");

describe("uiTargetNumberOf (V2 3.8)", () => {
  it("UI 대상끼리 1부터 번호, 앞 대상을 지우면 다시 매김, UI 대상이 아니면 null", () => {
    expect(uiTargetNumberOf([FILE, A, IMG, B], B.id)).toBe(2);
    expect(uiTargetNumberOf([FILE, B], B.id)).toBe(1);
    expect(uiTargetNumberOf([FILE], FILE.id)).toBeNull();
  });
});

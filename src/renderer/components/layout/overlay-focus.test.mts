import { describe, expect, it } from "vitest";
import { collapsedFocusTarget, overlayFocusTarget, shouldRestoreFocus } from "./overlay-focus.mts";

// 선택자별 결과를 정해 두는 가짜 루트
const rootWith = (found: Readonly<Record<string, string>>) => ({
  querySelector: (selector: string) =>
    (Object.entries(found).find(([key]) => selector.includes(key))?.[1] ?? null) as unknown as HTMLElement | null,
});

describe("overlayFocusTarget", () => {
  it("검색 입력 → 목록 → 긴 입력 → 첫 버튼 순 (탐색기면 머리 버튼보다 트리)", () => {
    expect(overlayFocusTarget(rootWith({ "role=tree": "tree", button: "new-file" }))).toBe("tree");
    expect(overlayFocusTarget(rootWith({ "input:not": "search", "role=tree": "tree" }))).toBe("search");
    expect(overlayFocusTarget(rootWith({ textarea: "commit", button: "stage" }))).toBe("commit");
    expect(overlayFocusTarget(rootWith({ button: "first" }))).toBe("first");
    expect(overlayFocusTarget(rootWith({}))).toBeNull();
  });
});

describe("shouldRestoreFocus", () => {
  const body = { name: "body" } as unknown as Element;
  const inside = { name: "inside" } as unknown as Element;
  const outside = { name: "outside" } as unknown as Element;
  const overlay = { contains: (node: Node | null) => node === (inside as unknown as Node) };
  it("오버레이 안이었거나 사라졌으면 돌려주고, 바깥으로 옮겼으면 그대로", () => {
    expect(shouldRestoreFocus(body, body, overlay)).toBe(true);
    expect(shouldRestoreFocus(null, body, overlay)).toBe(true);
    expect(shouldRestoreFocus(inside, body, overlay)).toBe(true);
    expect(shouldRestoreFocus(outside, body, overlay)).toBe(false);
  });
});

describe("collapsedFocusTarget (목업 09-01)", () => {
  const inside = { name: "xterm" } as unknown as Element;
  const outside = { name: "editor", isConnected: true } as unknown as Element & { isConnected: boolean };
  const gone = { name: "old", isConnected: false };
  const panel = { contains: (node: Node | null) => node === (inside as unknown as Node) };
  it("접힌 패널 안에 포커스가 남으면 들어오기 전 자리로, 그 자리가 없으면 입력창, 밖이면 그대로", () => {
    expect(collapsedFocusTarget(inside, panel, outside)).toBe("back");
    expect(collapsedFocusTarget(inside, panel, gone)).toBe("composer");
    expect(collapsedFocusTarget(inside, panel, null)).toBe("composer");
    expect(collapsedFocusTarget(outside, panel, outside)).toBeNull();
    expect(collapsedFocusTarget(inside, null, outside)).toBeNull();
  });
});

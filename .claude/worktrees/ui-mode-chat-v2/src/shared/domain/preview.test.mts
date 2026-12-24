import { describe, expect, it } from "vitest";
import {
  PageCommandSchema,
  PageMessageSchema,
  PickedElementSchema,
  PickMessageSchema,
  hiddenWebPortsOf,
  isPreviewStart,
  portOfUrl,
  previewCandidates,
  previewNavigation,
  previewTargets,
  previewUrlOf,
} from "./preview.mts";

const R = { x: 0, y: 0, width: 10, height: 10 };
const EL = { tag: "button", classes: ["btn"], text: "로그인", path: "main > button", source: null, rect: R };

describe("프리뷰 규칙", () => {
  it("주소 만들기·시작 주소·이동 허용", () => {
    expect(previewUrlOf({ kind: "web", port: 5173, path: "/login" })).toBe("http://localhost:5173/login");
    expect(isPreviewStart("http://127.0.0.1:3000/")).toBe(true);
    expect(isPreviewStart("https://localhost:5173/")).toBe(false);
    expect(isPreviewStart("http://example.com/")).toBe(false);
    expect(isPreviewStart("not a url")).toBe(false);
    expect(previewNavigation("https://auth.example.com/login")).toBe("allow");
    expect(previewNavigation("http://localhost:5173/a")).toBe("allow");
    expect(previewNavigation("file:///etc/passwd")).toBe("block");
    expect(previewNavigation("http://example.com/")).toBe("block");
  });

  it("포트 읽기·후보 합치기", () => {
    expect(portOfUrl("http://localhost:8080/")).toBe(8080);
    expect(portOfUrl("http://localhost/")).toBeNull();
    expect(portOfUrl("garbage")).toBeNull();
    expect(previewCandidates([5173], ["http://localhost:8080/", "http://localhost:5173/"])).toEqual([5173, 8080]);
  });

  it("Electron 앱 화면 서버 포트는 웹 후보에서 뺌 (E10)", () =>
    expect(
      previewTargets({
        webPorts: [5173, 3000],
        debugPorts: [9222],
        hiddenWebPorts: hiddenWebPortsOf(["http://localhost:5173/#/"]),
      }),
    ).toEqual([
      { kind: "web", port: 3000, path: "/" },
      { kind: "electron", port: 9222, pageId: null },
    ]));

  it("page 주소 중 루프백 http만 숨김 포트로", () =>
    expect(hiddenWebPortsOf(["file:///app/index.html", "http://127.0.0.1:5173/", "http://localhost:5173/#/x"])).toEqual(
      [5173],
    ));

  it("선택 메시지 스키마 제한", () => {
    expect(PickMessageSchema.safeParse({ kind: "element", element: EL }).success).toBe(true);
    expect(PickMessageSchema.safeParse({ kind: "area", rect: R, elements: Array(10).fill(EL) }).success).toBe(true);
    expect(PickMessageSchema.safeParse({ kind: "area", rect: R, elements: Array(11).fill(EL) }).success).toBe(false);
    expect(PickMessageSchema.safeParse({ kind: "stale" }).success).toBe(true);
    expect(PickedElementSchema.safeParse({ ...EL, text: "x".repeat(81) }).success).toBe(false);
  });

  it("<select> 메시지·명령 제한 (E12)", () => {
    const select = (count: number, label = "옵션") => ({
      kind: "select",
      rect: R,
      options: Array(count).fill({ label, disabled: false }),
      selectedIndex: 0,
    });
    expect(PageMessageSchema.safeParse(select(500)).success).toBe(true);
    expect(PageMessageSchema.safeParse(select(501)).success).toBe(false);
    expect(PageMessageSchema.safeParse(select(1, "x".repeat(201))).success).toBe(false);
    expect(PageMessageSchema.safeParse({ kind: "element", element: EL }).success).toBe(true);
    expect(PageCommandSchema.safeParse({ type: "selectValue", index: 3 }).success).toBe(true);
    expect(PageCommandSchema.safeParse({ type: "selectValue", index: -1 }).success).toBe(false);
  });

  it("핀 명령: id 64자까지, hint 번호 1~5", () => {
    const pin = { type: "pin", id: "x".repeat(64), rect: R, state: "active" };
    expect(PageCommandSchema.safeParse(pin).success).toBe(true);
    expect(PageCommandSchema.safeParse({ ...pin, id: "x".repeat(65) }).success).toBe(false);
    expect(PageCommandSchema.safeParse({ type: "pin", rect: R, state: "active" }).success).toBe(false);
    expect(PageCommandSchema.safeParse({ ...pin, state: "hint", index: 5 }).success).toBe(true);
    expect(PageCommandSchema.safeParse({ ...pin, state: "hint", index: 6 }).success).toBe(false);
  });
});

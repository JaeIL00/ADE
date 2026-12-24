import { describe, expect, it } from "vitest";
import { CASCADE_OFFSET, cascadePosition, targetWindowOf, windowUrlOf, windowWithRoot } from "./window-model.mts";

describe("windowWithRoot", () => {
  const entries = [
    { id: 1, root: "/a" },
    { id: 2, root: null },
    { id: 3, root: "/b" },
  ];

  it("같은 프로젝트를 연 창 id, 없으면 null", () => {
    expect(windowWithRoot(entries, "/b")).toBe(3);
    expect(windowWithRoot(entries, "/c")).toBeNull();
  });

  it("요청한 창 자신은 제외", () => {
    expect(windowWithRoot(entries, "/a", 1)).toBeNull();
  });
});

describe("targetWindowOf", () => {
  it("지정한 창 → 마지막 포커스 창 → 첫 창 순서", () => {
    expect(targetWindowOf([1, 2, 3], 2, 3)).toBe(2);
    expect(targetWindowOf([1, 2, 3], null, 3)).toBe(3);
    expect(targetWindowOf([1, 2, 3], 9, 8)).toBe(1);
    expect(targetWindowOf([], 1, 1)).toBeNull();
  });
});

describe("cascadePosition", () => {
  const area = { x: 0, y: 25, width: 1920, height: 1055 };

  it("기준 창에서 오른쪽 아래로 비켜 놓음", () => {
    expect(cascadePosition({ x: 100, y: 100, width: 1440, height: 900 }, area)).toEqual({
      x: 100 + CASCADE_OFFSET,
      y: 100 + CASCADE_OFFSET,
    });
  });

  it("화면 밖으로 나가면 작업 영역 왼쪽 위로", () => {
    expect(cascadePosition({ x: 470, y: 170, width: 1440, height: 900 }, area)).toEqual({ x: 0, y: 25 });
  });

  it("기준 창이 없으면 기본 위치(null)", () => {
    expect(cascadePosition(null, area)).toBeNull();
  });
});

describe("windowUrlOf", () => {
  it("프로젝트 경로는 ?root= 로 인코딩", () => {
    expect(windowUrlOf("app://bundle/index.html", "/Users/me/my app")).toBe(
      "app://bundle/index.html?root=%2FUsers%2Fme%2Fmy+app",
    );
    expect(windowUrlOf("http://localhost:5173", null)).toBe("http://localhost:5173");
  });
});

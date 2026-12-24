import { describe, expect, it } from "vitest";
import { nextWrap } from "./code-wrap.mts";

describe("nextWrap", () => {
  it("auto면 지금 보이는 것의 반대", () => {
    expect(nextWrap("auto", true)).toBe("off");
    expect(nextWrap("auto", false)).toBe("on");
  });
  it("사용자가 고른 값이면 뒤집기", () => {
    expect(nextWrap("on", true)).toBe("off");
    expect(nextWrap("off", false)).toBe("on");
  });
});

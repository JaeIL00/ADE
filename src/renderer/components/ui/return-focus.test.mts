import { describe, expect, it } from "vitest";
import { pickReturnFocus } from "./return-focus.mts";

describe("pickReturnFocus", () => {
  const element = (isConnected: boolean) => ({ isConnected, focus: () => undefined });

  it("연 직전 요소가 화면에 남아 있으면 그곳, 사라졌거나 없으면 기본 동작", () => {
    const kept = element(true);
    expect(pickReturnFocus(kept)).toBe(kept);
    expect(pickReturnFocus(element(false))).toBe(true);
    expect(pickReturnFocus(null)).toBe(true);
  });
});

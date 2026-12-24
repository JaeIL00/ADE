import { describe, expect, it } from "vitest";
import { closeTargetOf } from "./close-target.mts";

describe("closeTargetOf", () => {
  it("포커스가 편집기·터미널이면 그 탭, 아니면 창 (VS Code처럼 닫을 탭이 없으면 창)", () => {
    expect(closeTargetOf(true, false)).toBe("editor");
    expect(closeTargetOf(false, true)).toBe("terminal");
    expect(closeTargetOf(false, false)).toBe("window");
  });
});

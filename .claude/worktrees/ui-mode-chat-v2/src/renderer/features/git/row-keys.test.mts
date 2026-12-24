import { describe, expect, it } from "vitest";
import { rowKeyAction } from "./row-keys.mts";

const key = (value: string, mods: Partial<{ metaKey: boolean; ctrlKey: boolean }> = {}) => ({
  key: value,
  metaKey: false,
  ctrlKey: false,
  ...mods,
});

describe("Git 행 키보드 (목업 08-02)", () => {
  const changes = [
    { icon: "discard" as const, label: "변경 취소" },
    { icon: "stage" as const, label: "stage" },
  ];
  const staged = [{ icon: "unstage" as const, label: "unstage" }];

  it("Space는 stage 토글, ⌘⌫는 변경 취소, 맨 ⌫·다른 키는 없음", () => {
    expect(rowKeyAction(key(" "), changes)?.label).toBe("stage");
    expect(rowKeyAction(key(" "), staged)?.label).toBe("unstage");
    expect(rowKeyAction(key("Backspace", { metaKey: true }), changes)?.label).toBe("변경 취소");
    expect(rowKeyAction(key("Backspace"), changes)).toBeNull();
    expect(rowKeyAction(key("Backspace", { metaKey: true }), staged)).toBeNull();
    expect(rowKeyAction(key("a"), changes)).toBeNull();
  });
});

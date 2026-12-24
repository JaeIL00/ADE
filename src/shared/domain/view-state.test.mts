import { describe, expect, it } from "vitest";
import { type ShortcutId, menuLabelOf } from "../shortcuts.mts";
import { VIEW_TOGGLES, viewChecksOf } from "./view-state.mts";

describe("보기 상태 → 메뉴 체크", () => {
  it("켜진 것만 체크", () => {
    expect(new Map(viewChecksOf({ side: true, review: false, bottom: true, compact: false, uiMode: true }))).toEqual(
      new Map([
        ["view.toggleSide", true],
        ["view.toggleReview", false],
        ["view.toggleTerminal", true],
        ["chat.compactView", false],
        ["view.uiMode", true],
      ]),
    );
  });

  it("체크 항목은 모두 메뉴 이름이 명사 (토글이라는 말을 쓰지 않음)", () => {
    Object.keys(VIEW_TOGGLES).forEach((id) => {
      const label = menuLabelOf(id as ShortcutId);
      expect(label).not.toContain("토글");
    });
  });
});

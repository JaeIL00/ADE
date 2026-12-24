import { describe, expect, it } from "vitest";
import { PALETTE_COMMANDS } from "#shared/domain/palette.mts";
import { COMMAND_ICONS } from "./command-icons.mts";

describe("팔레트 명령 아이콘 (DS 9.1)", () => {
  it("대상이 있는 명령은 키보드 아이콘이 아닌 개념 아이콘", () => {
    const keyboardOnly = PALETTE_COMMANDS.filter((id) => COMMAND_ICONS[id] === "shortcuts");
    // Tab 키로 포커스 이동은 대상 없는 키보드 동작 자체
    expect(keyboardOnly).toEqual(["chat.focusComposer", "view.focusChat", "editor.toggleTabFocus"]);
  });
});

import { describe, expect, it } from "vitest";
import { SHORTCUTS, type ShortcutId } from "#shared/shortcuts.mts";
import { layoutActionFor } from "./layout-commands.mts";

describe("layoutActionFor", () => {
  it("패널 토글 단축키를 레이아웃 동작으로 바꾼다", () => {
    expect(layoutActionFor("view.toggleSide")).toEqual({ type: "toggle", pane: "side" });
    expect(layoutActionFor("view.toggleReview")).toEqual({ type: "toggle", pane: "review" });
    expect(layoutActionFor("view.toggleTerminal")).toEqual({ type: "toggle", pane: "bottom" });
    expect(layoutActionFor("view.focusChat")).toEqual({ type: "preset", preset: "chat" });
    expect(layoutActionFor("view.problems")).toEqual({ type: "bottomTab", tab: "problems", reveal: true });
  });

  it("레이아웃과 무관한 명령은 null", () => {
    expect(layoutActionFor("chat.new")).toBeNull();
  });

  it("view.* 전역 명령은 모두 처리한다 (확대·축소는 Main이 처리)", () => {
    const unhandled = (Object.keys(SHORTCUTS) as ShortcutId[])
      .filter((id) => id.startsWith("view.") && !id.startsWith("view.zoom"))
      .filter((id) => layoutActionFor(id) === null);
    expect(unhandled).toEqual([]);
  });
});

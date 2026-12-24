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

  it("⌘⇧O는 사이드 패널이 아니라 대화 오른쪽 개요 열을 여닫는다", () => {
    expect(layoutActionFor("view.overview")).toEqual({ type: "toggleOverview" });
  });

  it("레이아웃과 무관한 명령은 null", () => {
    expect(layoutActionFor("chat.new")).toBeNull();
  });

  it("view.* 전역 명령은 모두 처리한다 (확대·축소·작업 공간 개요는 Main, UI 모드는 프리뷰 스토어가 처리)", () => {
    const unhandled = (Object.keys(SHORTCUTS) as ShortcutId[])
      // UI 모드는 프리뷰 스토어가 레이아웃 동작을 보냄
      .filter(
        (id) =>
          id.startsWith("view.") && !id.startsWith("view.zoom") && id !== "view.workspaces" && id !== "view.uiMode",
      )
      .filter((id) => layoutActionFor(id) === null);
    expect(unhandled).toEqual([]);
  });
});

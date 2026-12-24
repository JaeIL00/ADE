import type { ShortcutId } from "#shared/shortcuts.mts";
import type { LayoutAction } from "./layout.mts";

// 메뉴·단축키 명령 → 레이아웃 동작 (레이아웃과 무관한 명령은 null)
export const layoutActionFor = (command: ShortcutId): LayoutAction | null => {
  switch (command) {
    case "view.toggleSide":
      return { type: "toggle", pane: "side" };
    case "view.toggleReview":
      return { type: "toggle", pane: "review" };
    case "view.toggleTerminal":
      return { type: "toggle", pane: "bottom" };
    case "view.explorer":
      return { type: "activity", activity: "explorer" };
    case "view.search":
      return { type: "activity", activity: "search" };
    case "view.git":
      return { type: "activity", activity: "git" };
    case "view.sessions":
      return { type: "activity", activity: "sessions" };
    case "view.rssh":
      return { type: "activity", activity: "rssh" };
    case "view.overview":
      return { type: "toggleOverview" };
    case "view.problems":
      return { type: "bottomTab", tab: "problems", reveal: true };
    case "view.focusChat":
      return { type: "preset", preset: "chat" };
    case "view.layoutBalanced":
      return { type: "preset", preset: "balanced" };
    case "view.layoutReview":
      return { type: "preset", preset: "review" };
    case "view.resetLayout":
      return { type: "resetLayout" };
    default:
      return null;
  }
};

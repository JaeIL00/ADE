import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// 커스텀 테마를 인식하는 tailwind-merge (ELECTRON_ARCHITECTURE 8.7)
const twMerge = extendTailwindMerge<"elevation" | "material" | "checkerboard">({
  extend: {
    theme: {
      spacing: [
        "inset-panel",
        "inset-content",
        "inset-card",
        "inset-dialog",
        "inset-page",
        "stack-xs",
        "stack-sm",
        "stack-md",
        "stack-lg",
        "stack-xl",
        "pane-gap",
        "bar-lg",
        "bar-md",
        "bar-sm",
        "control-mini",
        "control-sm",
        "control-md",
        "control-lg",
        "tree-row",
        "tree-icon",
        "content-max",
        "alert",
        "sheet",
        "traffic",
        "find-input",
        "find-status",
        "number-field",
        "settings-field",
        "settings-pane",
        "session-row",
        "chat-overview",
      ],
      radius: ["pane", "composer"],
      text: [
        "large-title",
        "title-1",
        "title-2",
        "headline",
        "body",
        "chat",
        "chat-heading",
        "doc-h2",
        "callout",
        "caption",
        "caption-2",
        "code",
        "terminal",
        "tree",
      ],
      font: ["ui", "display", "mono"],
      ease: ["standard", "spring", "exit"],
    },
    classGroups: {
      elevation: ["elevation-sm", "elevation-md", "elevation-lg", "elevation-xl"],
      material: ["glass-l1", "glass-l3", "glass-l3-sm", "surface-l2", "modal-l4", "popover-solid"],
      // 배경 그림 커스텀 유틸리티: bg- 접두어라 배경색으로 읽혀 bg-surface 등과 지워지지 않게 따로 묶음
      checkerboard: ["bg-checkerboard"],
    },
  },
});

// 클래스 병합 유틸
export const cn = (...inputs: ClassValue[]): string => twMerge(clsx(inputs));

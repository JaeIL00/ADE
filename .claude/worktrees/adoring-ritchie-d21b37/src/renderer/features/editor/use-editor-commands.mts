import { useEffect } from "react";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { useEditorStore } from "../../stores/editor.mts";
import type { MountedEditor } from "./use-gutter.mts";

// 앱 명령 → Monaco 동작 (팔레트·단축키 목록에서 실행해도 편집기 안 키와 같은 결과)
const ACTIONS: Readonly<Record<string, string>> = {
  "editor.gotoLine": "editor.action.gotoLine",
  "editor.nextProblem": "editor.action.marker.next",
};

/**
 * 팔레트에서 고른 편집기 명령을 지금 보이는 편집기가 실행 (편집기에 포커스를 주고)
 */
export const useEditorCommands = (mounted: MountedEditor | null, path: ProjectPath): void => {
  useEffect(
    () =>
      hasAdeBridge()
        ? window.ade.onMainEvent((event) => {
            const action = event.type === "menu.command" ? ACTIONS[event.command] : undefined;
            const state = useEditorStore.getState();
            const active = state.tabs.find((tab) => tab.key === state.active)?.path === path;
            active && action && mounted?.editor.focus();
            active && action && mounted?.editor.trigger("palette", action, null);
          })
        : undefined,
    [mounted, path],
  );
};

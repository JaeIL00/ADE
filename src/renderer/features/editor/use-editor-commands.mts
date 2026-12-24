import { useEffect } from "react";
import { onScopeEvent } from "../../ipc/main-events.mts";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { useEditorStore } from "../../stores/editor.mts";
import { enteredScope, useScope } from "../../stores/scope.mts";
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
  const editorApi = useEditorStore.useApi();
  const scope = useScope();
  useEffect(
    () =>
      hasAdeBridge()
        ? onScopeEvent(scope, (event) => {
            const action = event.type === "menu.command" ? ACTIONS[event.command] : undefined;
            const state = editorApi.getState();
            // 숨겨진 작업 공간의 편집기는 포커스를 가져가지 않게 들어간 범위만
            const active =
              enteredScope() === scope && state.tabs.find((tab) => tab.key === state.active)?.path === path;
            active && action && mounted?.editor.focus();
            active && action && mounted?.editor.trigger("palette", action, null);
          })
        : undefined,
    [mounted, path, editorApi, scope],
  );
};

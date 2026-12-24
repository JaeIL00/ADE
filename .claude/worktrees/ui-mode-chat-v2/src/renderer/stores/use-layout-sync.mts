import { useEffect, useState } from "react";
import { onScopeEvent } from "../ipc/main-events.mts";
import { layoutActionFor } from "./layout-commands.mts";
import { toSavedLayout, useLayoutStore } from "./layout.mts";
import { enteredScope, useScope } from "./scope.mts";

// 레이아웃 저장 디바운스 (M1-09)
const SAVE_DEBOUNCE_MS = 300;

/**
 * 레이아웃 동기화: 메뉴 명령 반영, 프로젝트별 저장값 복원·저장 (LY-03)
 * @param root - 열린 프로젝트 루트 (없으면 저장하지 않음)
 * @returns 복원이 끝났는지 (끝나기 전에는 패널 그룹을 그리지 않아 defaultLayout이 적용되게 함)
 */
export const useLayoutSync = (root: string | null, hasBridge: boolean): boolean => {
  const [restored, setRestored] = useState(root === null || !hasBridge);
  // 이 작업 공간 범위의 레이아웃 스토어
  const scope = useScope();
  const layoutApi = useLayoutStore.useApi();

  // 메뉴·전역 단축키 → 레이아웃 동작 (숨겨진 작업 공간은 제 레이아웃을 바꾸지 않게 들어간 범위만)
  useEffect(
    () =>
      hasBridge
        ? onScopeEvent(scope, (event) => {
            const action = event.type === "menu.command" ? layoutActionFor(event.command) : null;
            action && enteredScope() === scope && layoutApi.getState().dispatch(action);
          })
        : undefined,
    [hasBridge, scope, layoutApi],
  );

  // 저장값 복원 후 변경을 디바운스 저장
  useEffect(() => {
    const active = { value: true, timer: undefined as ReturnType<typeof setTimeout> | undefined };
    // 설정 › 레이아웃: 프로젝트별 기억을 끄면 복원·저장하지 않음 (늘 기본 프리셋으로 시작)
    const remember = { value: true };
    const save = (): void => {
      clearTimeout(active.timer);
      active.timer = remember.value
        ? setTimeout(() => {
            root &&
              void window.ade.invoke("project.update", {
                root,
                patch: { layout: toSavedLayout(layoutApi.getState()) },
              });
          }, SAVE_DEBOUNCE_MS)
        : undefined;
    };
    const start = async (): Promise<() => void> => {
      const config = await window.ade.invoke("settings.get", {});
      const prefs = config.ok ? config.value.layout : null;
      remember.value = prefs?.rememberPerProject ?? true;
      prefs &&
        layoutApi.getState().dispatch({
          type: "prefs",
          prefs: { defaultPreset: prefs.defaultPreset, autoOpenReview: prefs.autoOpenReview },
        });
      const saved = root && config.ok && remember.value ? config.value.projects[root]?.layout : null;
      active.value && layoutApi.getState().dispatch({ type: "restore", saved: saved ?? null });
      active.value && setRestored(true);
      const offSettings = onScopeEvent(scope, (event) => {
        const next = event.type === "settings.changed" ? event.config.layout : null;
        next && (remember.value = next.rememberPerProject);
        next &&
          layoutApi.getState().dispatch({
            type: "prefs",
            prefs: { defaultPreset: next.defaultPreset, autoOpenReview: next.autoOpenReview },
          });
      });
      const offLayout = layoutApi.subscribe((state, previous) => {
        (state.collapsed !== previous.collapsed ||
          state.groups !== previous.groups ||
          state.overviewOpen !== previous.overviewOpen) &&
          save();
      });
      return () => {
        offSettings();
        offLayout();
      };
    };
    const unsubscribe = root && hasBridge ? start() : Promise.resolve(() => undefined);
    return () => {
      active.value = false;
      clearTimeout(active.timer);
      void unsubscribe.then((stop) => stop());
    };
  }, [scope, root, hasBridge, layoutApi]);

  return restored;
};

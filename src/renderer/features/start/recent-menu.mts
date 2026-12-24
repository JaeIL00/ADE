import { useCallback } from "react";
import type { ContextMenuItem } from "#shared/ipc/main.contract.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { failureMessage } from "../../lib/error-text.mts";
import { errorToast, useToast } from "../../components/ui/Toast.tsx";
import type { RecentProjectItem } from "./RecentProjectList.tsx";

type RecentCommand = "newWindow" | "reveal" | "copyPath" | "remove";

/**
 * 최근 프로젝트 우클릭 메뉴 (UX 리서치 7.3): 새 창에서 열기 · Finder에서 보기 · 경로 복사 · 목록에서 제거
 * @param canNewWindow - 새 창으로 열 수 있는 곳 (타이틀 바 전환기)
 */
export const recentMenuItems = (project: RecentProjectItem, canNewWindow: boolean): readonly ContextMenuItem[] => [
  ...(canNewWindow
    ? [
        { type: "item" as const, id: "newWindow", label: "새 창에서 열기", enabled: project.exists },
        { type: "separator" as const },
      ]
    : []),
  { type: "item", id: "reveal", label: "Finder에서 보기", enabled: project.exists },
  { type: "item", id: "copyPath", label: "경로 복사" },
  { type: "separator" },
  { type: "item", id: "remove", label: "목록에서 제거" },
];

/**
 * 행 우클릭 → 네이티브 메뉴 → 고른 동작 실행
 * @returns 행에 붙일 onContextMenu 처리기
 */
export const useRecentContextMenu = (
  onRemove: (root: string) => void,
  onOpenInNewWindow?: (root: string) => void,
): ((project: RecentProjectItem) => (event: React.MouseEvent) => void) => {
  const toast = useToast();
  return useCallback(
    (project) => (event) => {
      event.preventDefault();
      const run: Record<RecentCommand, () => void> = {
        newWindow: () => onOpenInNewWindow?.(project.root),
        // 결과가 화면에 안 보이는 동작이라 탐색기 "경로 복사"처럼 토스트로 알림, 실패는 다음 행동까지
        reveal: () =>
          void window.ade.invoke("projects.reveal", { root: project.root }).then((result) => {
            result.ok || toast.add(errorToast(failureMessage("Finder에서 열지 못했습니다.", result.error)));
          }),
        copyPath: () =>
          void window.ade.invoke("clipboard.writeText", { text: project.root }).then((result) => {
            result.ok
              ? toast.add({ title: "경로 복사함", type: "success" })
              : toast.add(errorToast(failureMessage("경로를 복사하지 못했습니다.", result.error)));
          }),
        remove: () => onRemove(project.root),
      };
      hasAdeBridge() &&
        void window.ade
          .invoke("contextMenu.popup", { items: [...recentMenuItems(project, onOpenInNewWindow !== undefined)] })
          .then((result) => {
            const id = result.ok ? (result.value.id as RecentCommand | null) : null;
            id && run[id]();
          });
    },
    [onRemove, onOpenInNewWindow, toast],
  );
};

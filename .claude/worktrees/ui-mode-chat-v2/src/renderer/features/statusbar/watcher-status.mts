import type { WatcherStatus } from "#shared/domain/fs-events.mts";

export type WatcherStatusView = { readonly text: string; readonly title: string };

const POLLING_NOTE =
  "네이티브 파일 감시를 쓰지 못해 폴링 중입니다. 펼친 폴더와 열린 파일의 변경만 감지하므로 다른 파일 변경은 Git 변경사항·탐색기에 늦게 보이거나 보이지 않을 수 있습니다.";

/**
 * 상태 바 파일 감시 항목 (폴링일 때만, 정상이면 숨김)
 * @returns 표시할 문구, 숨기면 null
 */
export const watcherStatusView = (status: WatcherStatus | undefined): WatcherStatusView | null =>
  status?.mode === "polling"
    ? {
        text: "파일 감시 제한됨",
        title: status.reason ? `${POLLING_NOTE} 원인: ${status.reason}` : POLLING_NOTE,
      }
    : null;

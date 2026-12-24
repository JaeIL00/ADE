import type { ProjectConfig } from "#shared/domain/config.mts";
import { relativeTimeText } from "#shared/domain/time-text.mts";
import type { TrustReport } from "#shared/domain/trust.mts";

// open: 바로 열기 · autoTrust: 확인할 것이 없어 신뢰를 기록하고 열기 · confirm: 신뢰 시트
export type TrustDecision = "open" | "autoTrust" | "confirm";

/**
 * 프로젝트를 열 때 신뢰 확인이 필요한지 (WS-03)
 * @param saved - config.json의 프로젝트 항목 (처음이면 undefined)
 */
export const trustDecision = (
  report: TrustReport,
  saved: Pick<ProjectConfig, "trusted" | "trustHash"> | undefined,
): TrustDecision => {
  const current = saved?.trusted === true && saved.trustHash === report.hash;
  return current ? "open" : report.needsConfirmation ? "confirm" : "autoTrust";
};

// 최근 프로젝트 "마지막 사용" 표시 (DS 11.18): 앱 공통 상대 시각 (DS 13.3)
export const formatRelativeTime = relativeTimeText;

// 경로의 마지막 폴더 이름
export const projectNameOf = (root: string): string => root.split("/").filter(Boolean).at(-1) ?? root;

// macOS 홈 폴더를 ~로 줄임 (/Users/jay/a → ~/a). 전체 경로는 행 툴팁에 남음
export const shortenHome = (path: string): string => path.replace(/^\/Users\/[^/]+(?=\/|$)/, "~");

/**
 * 끌어다 놓은 폴더 경로 (목업 01-01): 파일 경로가 있으면 첫 번째, 없으면 text/uri-list의 첫 file:// 주소
 * @param paths - 놓은 파일들의 경로 (경로를 모르면 빈 문자열)
 * @param uriList - text/uri-list (줄마다 주소, #은 주석)
 */
export const droppedPathOf = (paths: readonly string[], uriList: string): string | null => {
  const fromFiles = paths.find((path) => path !== "");
  const uri = uriList
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith("file://"));
  return fromFiles ?? (uri ? decodeURIComponent(new URL(uri).pathname) : null);
};

// 바로 열기 단축키 수 (⌘1~9, 목업 01-02)
export const RECENT_SHORTCUTS = 9;

type KeyLike = {
  readonly key: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
};

// ⌘1~9 → 최근 목록 순번(0부터), 다른 키면 null
export const recentShortcutIndex = (event: KeyLike): number | null =>
  (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && /^[1-9]$/.test(event.key)
    ? Number(event.key) - 1
    : null;

/**
 * 최근 목록 키보드 이동 (목업 01-02 ↑↓): 열 수 있는 행만 오가고 끝에서 멈춤
 * @param current - 지금 포커스 행 순번 (목록 밖이면 -1)
 * @param enabled - 행마다 열 수 있는지 (없는 폴더는 건너뜀)
 * @returns 옮길 순번, 처리하지 않는 키·더 갈 곳이 없으면 null
 */
export const nextRecentFocus = (key: string, current: number, enabled: readonly boolean[]): number | null => {
  const indices = enabled.flatMap((on, index) => (on ? [index] : []));
  const target =
    key === "Home"
      ? indices[0]
      : key === "End"
        ? indices.at(-1)
        : key === "ArrowDown"
          ? indices.find((index) => index > current)
          : key === "ArrowUp"
            ? indices.findLast((index) => index < current)
            : undefined;
  return target === undefined || target === current ? null : target;
};

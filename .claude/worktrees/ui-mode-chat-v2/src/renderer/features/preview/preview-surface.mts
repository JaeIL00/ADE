// 프리뷰 손잡이 (설계 UI-MODE-ELECTRON 5.5): webview와 Electron 앱 화면(캔버스)을 머리·입력창·보내기가 같은 방식으로 다룸
import type { PageCommand, Rect, Size } from "#shared/domain/preview.mts";

export type PreviewSurface = {
  readonly back: () => void;
  readonly forward: () => void;
  readonly reload: () => void;
  // 지금 origin 안의 경로로 이동
  readonly goPath: (path: string) => void;
  // 선택 상태·지우기·핀 (webview는 기존 preload 채널로)
  readonly command: (command: PageCommand) => void;
  // rect는 앱 화면 좌표, 못 찍으면 null
  readonly capture: (
    rect: Rect,
  ) => Promise<{ readonly data: string; readonly width: number; readonly height: number } | null>;
  // 앱 화면 CSS 크기
  readonly viewport: () => Size;
  // 앱 좌표 → 프리뷰 칸 좌표 (webview는 그대로)
  readonly toPane: (rect: Rect) => Rect;
};

// 스플리터 양쪽 패널 크기 (목업 02-03 드래그 툴팁 "대화 512px · 검토 620px")
export type PaneSize = { readonly label: string; readonly px: number; readonly min: number };

/**
 * 패널 하나 "검토 620px" — 최소에 닿으면 "(최소)": 더 끌어도 멈추는 이유
 */
export const paneSizeText = ({ label, px, min }: PaneSize): string =>
  `${label} ${Math.round(px)}px${Math.round(px) <= min ? " (최소)" : ""}`;

/**
 * 양쪽 크기 (왼쪽·위 먼저 — 화면 배치와 같은 순서)
 */
export const splitSizeText = (first: PaneSize, second: PaneSize): string =>
  `${paneSizeText(first)} · ${paneSizeText(second)}`;

// 툴팁 자리 계산 상수: 경계에서 띄우는 거리 · 툴팁이 차지할 대략의 폭·높이 · 창 가장자리 여백
const TIP_OFFSET = 14;
const TIP_WIDTH = 260;
const TIP_HEIGHT = 28;
const TIP_MARGIN = 8;

type Box = { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };

// 툴팁 위치 (left·right 중 하나만, fixed 기준)
export type TipPosition = { readonly left: number | null; readonly right: number | null; readonly top: number };

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

/**
 * 끄는 동안 툴팁 자리 (목업 02-03 "경계 바로 옆"): 경계를 따라가고 커서는 경계 방향의 위치만 씀
 * 커서가 창 밖으로 나가도(최소에 닿아 경계가 멈춘 뒤) 툴팁은 경계 옆 창 안에 남음
 * @param edge - 스플리터 상자 · cursor - 커서 · vertical - 위아래 패널 사이 · view - 창 크기
 */
export const splitTipPosition = (
  edge: Box,
  cursor: { readonly x: number; readonly y: number },
  vertical: boolean,
  view: { readonly width: number; readonly height: number },
): TipPosition =>
  vertical
    ? {
        left: clamp(cursor.x + TIP_OFFSET, TIP_MARGIN, view.width - TIP_WIDTH - TIP_MARGIN),
        right: null,
        top:
          edge.bottom + TIP_OFFSET + TIP_HEIGHT > view.height
            ? edge.top - TIP_OFFSET - TIP_HEIGHT
            : edge.bottom + TIP_OFFSET,
      }
    : {
        // 오른쪽 자리가 모자라면 경계 왼쪽에
        left: edge.right + TIP_OFFSET + TIP_WIDTH > view.width ? null : edge.right + TIP_OFFSET,
        right: edge.right + TIP_OFFSET + TIP_WIDTH > view.width ? view.width - edge.left + TIP_OFFSET : null,
        top: clamp(cursor.y + TIP_OFFSET, TIP_MARGIN, view.height - TIP_HEIGHT - TIP_MARGIN),
      };

// 접힐 수 있는 쪽 (왼쪽·위 패널 = before, 오른쪽·아래 = after)
export type CollapseSide = "before" | "after";

// 접힘 예고를 띄우기 시작하는 넘침 (스플리터 6px 안에서 잡은 위치 차이를 흡수)
const HINT_DEAD_ZONE = 6;

/**
 * 접힘 예고 (목업 02-05 ④, DS 10.5 스냅): 최소에 닿아 경계가 멈춘 뒤 커서가 더 넘어가면 그쪽 패널이 곧 접힘
 * 경계가 커서를 따라오는 동안은 넘침이 없어 예고하지 않음, 라이브러리가 접는 지점(최소의 절반)을 넘으면 이미 접힘
 * @param limits - 쪽별 접히는 넘침(px), 접히지 않는 쪽은 비움
 */
export const collapseHintOf = (
  edge: Box,
  cursor: { readonly x: number; readonly y: number },
  vertical: boolean,
  limits: { readonly before?: number; readonly after?: number },
): CollapseSide | null => {
  const before = vertical ? edge.top - cursor.y : edge.left - cursor.x;
  const after = vertical ? cursor.y - edge.bottom : cursor.x - edge.right;
  const within = (overshoot: number, limit: number | undefined): boolean =>
    limit !== undefined && overshoot > HINT_DEAD_ZONE && overshoot < limit;
  return within(before, limits.before) ? "before" : within(after, limits.after) ? "after" : null;
};

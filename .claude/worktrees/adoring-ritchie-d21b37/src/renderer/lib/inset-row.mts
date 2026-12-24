import type { CSSProperties } from "react";

// 안쪽 목록 행 (DS 6.1): 패널 좌우 4px 안의 8px 둥근 행. 바깥 4 + 안쪽 8 = 글자·동작 버튼은 가장자리에서 12px 그대로
export const insetRow = "mx-2 rounded-md pr-4";

// 트리 들여쓰기: 바깥 여백만큼 빼서 정렬선 A(--inset-panel) 유지
export const insetRowIndent = (depth: number): CSSProperties => ({
  paddingInlineStart: `calc(var(--inset-panel) - var(--space-2) + ${depth} * var(--space-5))`,
});

import { commandSegments, unwrap } from "./destructive.mts";

// 에이전트가 직접 하면 안 되는 명령: 병합·승인은 ADE 병합 버튼으로만 (병합 준비 기획 §4-⑧)
const FORBIDDEN: readonly RegExp[] = [
  /^gh\s+pr\s+merge(\s|$)/,
  // -a는 묶음 단축 옵션(-ab "본문")까지
  /^gh\s+pr\s+review\s+(.*\s)?(--approve|-a\w*)(\s|=|$)/,
  /^tea\s+(pulls?|pr)\s+merge(\s|$)/,
];

/**
 * 셸 명령 안의 금지 명령 조각
 * @returns 처음 걸린 조각 원문, 없으면 null
 */
export const forbiddenAgentCommandOf = (command: string): string | null =>
  commandSegments(command).find((segment) => FORBIDDEN.some((pattern) => pattern.test(unwrap(segment)))) ?? null;

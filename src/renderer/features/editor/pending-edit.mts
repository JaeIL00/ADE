import type { ToolCall } from "#shared/domain/tool.mts";

// 승인 대기 중인 편집·작성 (목업 06-01 에디터 배너)
type PendingTarget = { readonly status: string; readonly tool: ToolCall };

/**
 * 이 파일을 바꾸려고 승인을 기다리는 도구 (호출 순서 첫 건)
 * @param absolute - 에디터 탭 파일의 절대 경로
 */
export const pendingEditOf = <T extends PendingTarget>(approvals: readonly T[], absolute: string): T | null =>
  approvals.find(
    (approval) =>
      approval.status === "pending" &&
      (approval.tool.kind === "edit" || approval.tool.kind === "write") &&
      approval.tool.path === absolute,
  ) ?? null;

// 끝 줄바꿈은 줄로 세지 않음 ("a\n" = 1줄)
const lineCount = (text: string): number => text.replace(/\n$/, "").split("\n").length;

/**
 * 바뀔 줄 범위 (지금 내용 기준 — 에디터에 보이는 줄, 대기 중 변경은 그려 넣지 않으므로): 찾지 못하거나 모두 바꾸기면 null
 * @param text - 디스크 내용 (Claude가 바꾸는 대상)
 */
export const pendingEditLines = (
  text: string,
  tool: ToolCall,
): { readonly start: number; readonly end: number } | null => {
  const index = tool.kind === "edit" && tool.oldString !== "" && !tool.replaceAll ? text.indexOf(tool.oldString) : -1;
  const start = index < 0 ? 0 : lineCount(text.slice(0, index) + "x");
  return tool.kind === "edit" && index >= 0 ? { start, end: start + lineCount(tool.oldString) - 1 } : null;
};

// 배너 문구: 무엇을 기다리는지 + 어디가 바뀌는지
export const pendingEditMessage = (
  tool: ToolCall,
  lines: { readonly start: number; readonly end: number } | null,
): string => {
  const what = tool.kind === "write" ? "덮어쓰기" : "수정";
  const where = lines ? ` · ${lines.start === lines.end ? lines.start : `${lines.start}–${lines.end}`}줄` : "";
  return `Claude가 이 파일의 ${what} 승인을 기다리고 있습니다${where}`;
};

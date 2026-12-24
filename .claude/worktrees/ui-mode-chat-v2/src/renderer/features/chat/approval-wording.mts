import type { ToolCall } from "#shared/domain/tool.mts";

// 기타 도구의 승인 머리글: 내부 도구 이름 대신 하려는 일 (DN)
export const OTHER_TITLE: Readonly<Record<string, string>> = {
  ExitPlanMode: "이 계획대로 진행할까요?",
  WebFetch: "웹 페이지를 가져오려고 합니다",
  WebSearch: "웹을 검색하려고 합니다",
  NotebookEdit: "노트북을 수정하려고 합니다",
  Skill: "스킬을 실행하려고 합니다",
  KillShell: "명령을 중지하려고 합니다",
  KillBash: "명령을 중지하려고 합니다",
};

/**
 * 앱의 문구(머리글·대상·미리보기)가 이 도구를 다 설명하는지
 * 그렇다면 SDK 원문("Claude wants to edit …", 영어·내부 도구 이름)은 같은 말의 반복이라 숨김
 * MCP·모르는 도구는 SDK 문구가 더 구체적이라 남김
 */
export const ownWording = (tool: ToolCall): boolean =>
  tool.kind === "edit" ||
  tool.kind === "write" ||
  tool.kind === "bash" ||
  (tool.kind === "other" && tool.name in OTHER_TITLE);

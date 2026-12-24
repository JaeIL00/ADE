import type { RiskLevel } from "#shared/domain/agent.mts";
import type { ToolCall } from "#shared/domain/tool.mts";
import { isDestructive } from "#shared/domain/destructive.mts";

// 파괴 명령 패턴은 화면(경고 문구·밑줄)과 함께 쓰므로 shared에 둠
export { commandSegments, isDestructive } from "#shared/domain/destructive.mts";

/**
 * 도구 호출 위험도 (DS 10.4): R0 조회 · R1 변경 · R2 실행 · R3 파괴
 * UI는 다시 판단하지 않고 이 값을 그대로 표시 (ARCH 5.3)
 */
export const riskOf = (tool: ToolCall): RiskLevel => {
  // 서브에이전트(task) 자체는 조회, 그 안의 도구는 각자 승인
  switch (tool.kind) {
    case "read":
    case "grep":
    case "glob":
    case "todoWrite":
    case "taskCreate":
    case "taskUpdate":
    case "askUserQuestion":
    case "task":
      return "R0";
    case "edit":
    case "write":
      return "R1";
    // 계획 승인(Plan 모드 나가기): 실행이 아니라 진행 결정 — 이후 편집·명령은 각자 승인 (경고 테두리로 놀라게 하지 않음)
    case "other":
      return tool.name === "ExitPlanMode" ? "R1" : "R2";
    case "bash":
      return isDestructive(tool.command) ? "R3" : "R2";
    // MCP·모르는 도구는 실행으로 간주 (보수적)
    default:
      return "R2";
  }
};

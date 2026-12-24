import type { ChatTool } from "../../stores/chat.mts";
import type { IconConcept } from "../../theme/icons.tsx";

// 도구 한 줄 설명: 동사·설명은 UI 글꼴, 경로·패턴처럼 복사해 쓰는 문자열만 고정폭 (DS 4.1)
export type ToolSummary = { readonly icon: IconConcept; readonly verb: string; readonly target?: string };

// 도구 → 아이콘·한 줄 설명 (위험도별 카드는 M2-09)
// 자주 쓰는 SDK 기본 도구는 사람이 읽는 말로 (내부 이름 "ExitPlanMode"·"WebFetch"를 보이지 않음, CE와 같은 원칙)
const stringOf = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;
const describeOther = (name: string, input: Readonly<Record<string, unknown>>): ToolSummary => {
  const target = (key: string): { readonly target?: string } => {
    const value = stringOf(input[key]);
    return value ? { target: value } : {};
  };
  switch (name) {
    case "ExitPlanMode":
      return { icon: "todoList", verb: "계획 검토" };
    case "WebFetch":
      return { icon: "toolWeb", verb: "웹 페이지", ...target("url") };
    case "WebSearch":
      return { icon: "toolWeb", verb: "웹 검색", ...target("query") };
    case "NotebookEdit":
      return { icon: "toolEdit", verb: "노트북 편집", ...target("notebook_path") };
    case "BashOutput":
      return { icon: "terminalCommand", verb: "명령 출력 확인" };
    case "KillShell":
    case "KillBash":
      return { icon: "stop", verb: "명령 중지" };
    case "Skill":
      return { icon: "skill", verb: "스킬", ...target("skill") };
    default:
      return { icon: "toolWeb", verb: name };
  }
};

export const describeTool = (tool: ChatTool["tool"], root?: string): ToolSummary => {
  // 프로젝트 안이면 프로젝트 기준으로 줄임: 루트의 파일이 "basic/demo.html"처럼 프로젝트 폴더 이름을 달지 않게
  const file = (path: string): string =>
    (root && path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path).split("/").slice(-2).join("/");
  switch (tool.kind) {
    case "read":
      return { icon: "toolRead", verb: "읽기", target: file(tool.path) };
    case "edit":
      return { icon: "toolEdit", verb: "편집", target: file(tool.path) };
    case "write":
      return { icon: "toolWrite", verb: "작성", target: file(tool.path) };
    case "bash":
      // 명령 전체는 카드 본문에 (헤더에는 사람이 읽는 설명)
      return { icon: "terminalCommand", verb: tool.description ?? "명령 실행" };
    case "grep":
      return { icon: "toolGrep", verb: "검색", target: tool.pattern };
    case "glob":
      return { icon: "toolGrep", verb: "찾기", target: tool.pattern };
    case "todoWrite":
      return { icon: "todoList", verb: `작업 목록 ${tool.todos.length}개` };
    case "taskCreate":
      return { icon: "todoList", verb: `작업 추가 · ${tool.subject}` };
    case "taskUpdate": {
      const action =
        tool.status === "completed"
          ? "완료"
          : tool.status === "in_progress"
            ? "시작"
            : tool.status === "deleted"
              ? "삭제"
              : "수정";
      // 작업 이름이 있으면 "작업 추가 · 이름"과 같은 꼴, 모르면 번호 (id만으로는 무슨 작업인지 알 수 없음)
      return {
        icon: "todoList",
        verb: tool.subject ? `작업 ${action} · ${tool.subject}` : `작업 #${tool.taskId} ${action}`,
      };
    }
    case "task":
      return { icon: "subagent", verb: `서브에이전트 · ${tool.description}` };
    case "mcp":
      return { icon: "mcpServer", verb: tool.server, target: tool.tool };
    case "askUserQuestion":
      return { icon: "help", verb: "질문" };
    case "other":
      return describeOther(tool.name, tool.input);
    default:
      return { icon: "toolWeb", verb: "" };
  }
};

/**
 * 입력창 진행 표시 한 줄 (도구 줄과 같은 말: 내부 도구 ID를 보이지 않음)
 * @returns 질문은 사용자를 기다리는 중이라 "답변 대기"
 */
export const progressLabel = (tool: ChatTool["tool"], root?: string): string => {
  const { verb, target } = describeTool(tool, root);
  return tool.kind === "askUserQuestion"
    ? "답변 대기"
    : tool.kind === "bash"
      ? (tool.description ?? tool.command)
      : target
        ? `${verb} · ${target}`
        : verb;
};

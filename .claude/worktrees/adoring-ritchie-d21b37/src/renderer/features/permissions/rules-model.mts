import type { SessionRule } from "#shared/domain/agent.mts";
import { type RuleFile, type RuleKind, type RuleSource, ruleLabel } from "#shared/domain/permission-rules.mts";
import type { IconConcept } from "../../theme/icons.tsx";

// 세그먼트 이름 (CLI /permissions의 Allow · Ask · Deny)
export const RULE_KIND_LABEL: Readonly<Record<RuleKind, string>> = { allow: "허용", ask: "확인", deny: "거부" };

const SOURCE_TITLE: Readonly<Record<RuleSource, string>> = { project: "프로젝트", local: "로컬", user: "사용자" };

// 규칙 그룹 (목업 14-12): 이 대화 → 프로젝트 → 로컬 → 사용자
export type RuleGroup = {
  readonly key: "session" | RuleSource;
  readonly title: string;
  // 머리에 보일 파일 경로 (이 대화는 없음)
  readonly path: string | null;
  readonly tracked: boolean;
  readonly unreadable: boolean;
  readonly rules: readonly string[];
};

/**
 * 고른 종류의 규칙 그룹: 이 대화의 "항상 허용"은 허용에만, 파일은 규칙이 있거나 읽지 못할 때만
 * @param files - permissions.list 결과 (출처 순서)
 * @param sessionRules - 이 대화에서 항상 허용한 규칙
 */
export const ruleGroupsOf = (
  files: readonly RuleFile[],
  sessionRules: readonly SessionRule[],
  kind: RuleKind,
): readonly RuleGroup[] => [
  ...(kind === "allow" && sessionRules.length > 0
    ? [
        {
          key: "session" as const,
          title: "이 대화",
          path: null,
          tracked: false,
          unreadable: false,
          rules: sessionRules.map(ruleLabel),
        },
      ]
    : []),
  ...files
    .filter((file) => file.unreadable || file.rules[kind].length > 0)
    .map((file) => ({
      key: file.source,
      title: SOURCE_TITLE[file.source],
      path: file.path,
      tracked: file.tracked,
      unreadable: file.unreadable,
      rules: file.rules[kind],
    })),
];

// 규칙 앞 도구 아이콘 (규칙 원문의 도구 이름으로)
export const ruleIconOf = (rule: string): IconConcept => {
  const tool = rule.split("(")[0] ?? rule;
  const icons: Readonly<Record<string, IconConcept>> = {
    Bash: "terminalCommand",
    Read: "toolRead",
    Grep: "toolGrep",
    Glob: "toolGrep",
    Edit: "toolEdit",
    MultiEdit: "toolEdit",
    NotebookEdit: "toolEdit",
    Write: "toolWrite",
    WebFetch: "toolWeb",
    WebSearch: "toolWeb",
    Task: "subagent",
    Agent: "subagent",
  };
  return tool.startsWith("mcp__") ? "mcpServer" : (icons[tool] ?? "permissionMode");
};

import { z } from "zod";
import { PERMISSION_MODES, type PermissionMode, type SessionRule } from "./agent.mts";

// "이 대화에서 항상 허용"을 고르면 바뀌는 것 (SDK 권한 제안): 규칙 추가 또는 권한 모드 전환
export type AlwaysScope =
  { readonly kind: "rule"; readonly rule: SessionRule } | { readonly kind: "mode"; readonly mode: PermissionMode };

const MODES: readonly string[] = PERMISSION_MODES;

/**
 * SDK 권한 제안(PermissionUpdate[]) → 세션 범위에서 바뀌는 것
 * 제안이 없으면 "항상 허용"은 이번만 허용과 같아짐 (카드에서 버튼을 숨기는 근거)
 */
export const alwaysScopeOf = (updates: readonly unknown[]): readonly AlwaysScope[] =>
  updates.flatMap((update): readonly AlwaysScope[] => {
    const value = update as { type?: unknown; destination?: unknown; rules?: unknown; mode?: unknown };
    const session = value.destination === "session";
    return session && value.type === "addRules" && Array.isArray(value.rules)
      ? value.rules.flatMap((rule): readonly AlwaysScope[] => {
          const item = rule as { toolName?: unknown; ruleContent?: unknown };
          return typeof item.toolName === "string"
            ? [
                {
                  kind: "rule",
                  rule: {
                    toolName: item.toolName,
                    ruleContent: typeof item.ruleContent === "string" ? item.ruleContent : null,
                  },
                },
              ]
            : [];
        })
      : session && value.type === "setMode" && typeof value.mode === "string" && MODES.includes(value.mode)
        ? [{ kind: "mode", mode: value.mode as PermissionMode }]
        : [];
  });

// 세션 규칙만 (허용 규칙 목록, CH-17)
export const sessionRulesOf = (updates: readonly unknown[]): readonly SessionRule[] =>
  alwaysScopeOf(updates).flatMap((scope) => (scope.kind === "rule" ? [scope.rule] : []));

// 규칙 한 줄 표기 "Bash(npm test:*)"
export const ruleLabel = (rule: SessionRule): string =>
  rule.ruleContent ? `${rule.toolName}(${rule.ruleContent})` : rule.toolName;

// 권한 규칙 종류 (CLI /permissions의 Allow · Ask · Deny)
export const RULE_KINDS = ["allow", "ask", "deny"] as const;
export type RuleKind = (typeof RULE_KINDS)[number];

// 규칙 파일 출처: 프로젝트(.claude/settings.json, 팀 공유) · 로컬(.claude/settings.local.json) · 사용자(~/.claude/settings.json)
export const RULE_SOURCES = ["project", "local", "user"] as const;
export type RuleSource = (typeof RULE_SOURCES)[number];

const RuleListsSchema = z.object({
  allow: z.array(z.string()).readonly(),
  ask: z.array(z.string()).readonly(),
  deny: z.array(z.string()).readonly(),
});
export type RuleLists = z.infer<typeof RuleListsSchema>;

export const RuleFileSchema = z.object({
  source: z.enum(RULE_SOURCES),
  // 보여 줄 경로 (프로젝트 기준 또는 ~ 줄임)
  path: z.string(),
  // 프로젝트 파일이 Git에 추적되는지 (해제가 팀 설정을 바꿈)
  tracked: z.boolean(),
  // JSON이 깨져 읽지 못함 (고치지 않고 알리기만)
  unreadable: z.boolean(),
  rules: RuleListsSchema,
});
export type RuleFile = z.infer<typeof RuleFileSchema>;

export const RuleEditSchema = z.object({
  source: z.enum(RULE_SOURCES),
  kind: z.enum(RULE_KINDS),
  rule: z.string().min(1).max(1000),
  // remove: 해제 · add: 되돌리기 (해제한 규칙을 다시 넣음)
  op: z.enum(["remove", "add"]),
});
export type RuleEdit = z.infer<typeof RuleEditSchema>;

export const EMPTY_RULES: RuleLists = { allow: [], ask: [], deny: [] };

const asRecord = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const stringsOf = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

/**
 * settings.json의 permissions에서 종류별 규칙
 * @param json - 파싱한 settings.json (모양이 달라도 빈 목록)
 */
export const rulesOf = (json: unknown): RuleLists => {
  const permissions = asRecord(asRecord(json)["permissions"]);
  return {
    allow: stringsOf(permissions["allow"]),
    ask: stringsOf(permissions["ask"]),
    deny: stringsOf(permissions["deny"]),
  };
};

/**
 * 규칙 하나를 빼거나 넣은 새 settings (다른 키는 그대로, 원본은 바꾸지 않음)
 * @returns 바뀐 settings 객체 — 이미 그 상태면 같은 내용
 */
export const editRules = (json: unknown, { kind, rule, op }: Pick<RuleEdit, "kind" | "rule" | "op">): unknown => {
  const settings = asRecord(json);
  const permissions = asRecord(settings["permissions"]);
  const current = Array.isArray(permissions[kind]) ? (permissions[kind] as readonly unknown[]) : [];
  const next =
    op === "remove" ? current.filter((item) => item !== rule) : current.includes(rule) ? current : [...current, rule];
  return { ...settings, permissions: { ...permissions, [kind]: next } };
};

// 종류별 규칙 수 (세그먼트 개수)
export const countRules = (files: readonly RuleLists[], kind: RuleKind): number =>
  files.reduce((total, lists) => total + lists[kind].length, 0);

// 규칙 문법: 도구 이름(PascalCase) + 선택적 (대상), MCP는 mcp__서버[__도구]
const TOOL_RULE = /^[A-Z][A-Za-z]*(\(.+\))?$/;
const MCP_RULE = /^mcp__[\w-]+(__[\w*-]+)?$/;

/**
 * 규칙 추가 검사 (목업 14-12 "규칙 추가…"): 빈 값 · 형식 · 같은 파일·종류에 이미 있음
 * @param existing - 저장할 파일의 그 종류 규칙
 * @returns 원인 + 고칠 방법, 문제없으면 null
 */
export const ruleInputError = (rule: string, existing: readonly string[]): string | null => {
  const value = rule.trim();
  return value === ""
    ? "규칙을 입력하세요."
    : !TOOL_RULE.test(value) && !MCP_RULE.test(value)
      ? "‘도구’ 또는 ‘도구(대상)’ 형식으로 쓰세요. 예: Bash(npm test:*)"
      : existing.includes(value)
        ? "이미 있는 규칙입니다."
        : null;
};

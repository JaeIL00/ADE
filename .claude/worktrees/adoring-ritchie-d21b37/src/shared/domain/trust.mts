import { z } from "zod";

// 신뢰 확인 대상 파일 (WS-03, 프로젝트 루트 기준)
export const TRUST_FILES = [".claude/settings.json", ".claude/settings.local.json", ".mcp.json"] as const;

export const TrustReportSchema = z.object({
  // 이벤트별 hook 명령 (matcher는 도구 조건)
  hooks: z.array(
    z.object({ file: z.string(), event: z.string(), matcher: z.string().optional(), commands: z.array(z.string()) }),
  ),
  // .mcp.json 서버: 이름과 실행 명령
  mcpServers: z.array(z.object({ name: z.string(), command: z.string() })),
  // 권한 규칙 (allow·deny)
  permissions: z.array(z.object({ file: z.string(), allow: z.array(z.string()), deny: z.array(z.string()) })),
  // JSON이 깨진 파일: 내용을 판단할 수 없으므로 확인 대상
  unreadable: z.array(z.string()),
  // 펼쳐 볼 원문 (각 파일 앞부분)
  sources: z.array(z.object({ file: z.string(), text: z.string() })),
  // 세 파일 내용 해시: 신뢰한 뒤 바뀌면 다시 확인
  hash: z.string(),
  needsConfirmation: z.boolean(),
});
export type TrustReport = z.infer<typeof TrustReportSchema>;

// 신뢰 항목 위험도 (목업 01-04·01-11 캡슐): 권한을 넓히지 않음 · 특정 명령 자동 허용 · 무엇이든·파괴적 명령 자동 허용
export type TrustRisk = "neutral" | "warning" | "danger";

// 확인 없이 무엇이든 실행하게 되는 허용 (도구 전체, 모든 인자)
const WIDE_OPEN = /^(Bash|Write|Edit|MultiEdit|WebFetch)(\((\*|:\*|\*:\*)?\))?$|^mcp__\*$|^\*$/;
// 지우기·밀어 넣기·권한 올리기처럼 되돌리기 어려운 명령
const DESTRUCTIVE = /\b(rm|push|sudo|chmod|chown|dd|mkfs|reset\s+--hard|clean\s+-[a-z]*f)\b/;

/**
 * 허용 규칙 하나의 위험도: 무엇이든·파괴적 명령이면 danger, 그 밖의 특정 허용은 warning
 * @param rule - "Bash(npm test:*)" 같은 규칙
 */
export const allowRuleRisk = (rule: string): Exclude<TrustRisk, "neutral"> =>
  WIDE_OPEN.test(rule.trim()) || DESTRUCTIVE.test(rule) ? "danger" : "warning";

/**
 * 권한 규칙 묶음의 위험도: 허용 중 가장 높은 것, 거부만 있으면 neutral (권한을 넓히지 않음)
 */
export const permissionsRisk = (allow: readonly string[]): TrustRisk =>
  allow.length === 0 ? "neutral" : allow.some((rule) => allowRuleRisk(rule) === "danger") ? "danger" : "warning";

// 신뢰 항목 키 (목업 01-11 재확인): 신뢰할 때 기억했다가 설정이 바뀌면 무엇이 새로 생기고 없어졌는지 비교
const SEP = "\u0000";
export const hookKey = (hook: TrustReport["hooks"][number], command: string): string =>
  ["hook", hook.file, hook.event, hook.matcher ?? "", command].join(SEP);
export const mcpKey = (server: TrustReport["mcpServers"][number]): string =>
  ["mcp", server.name, server.command].join(SEP);
export const ruleKey = (file: string, kind: "allow" | "deny", rule: string): string =>
  ["rule", file, kind, rule].join(SEP);
const unreadableKey = (file: string): string => ["unreadable", file].join(SEP);

/**
 * 보고서의 모든 항목 키 (신뢰할 때 설정에 기억)
 */
export const trustKeysOf = (report: TrustReport): readonly string[] => [
  ...report.hooks.flatMap((hook) => hook.commands.map((command) => hookKey(hook, command))),
  ...report.mcpServers.map(mcpKey),
  ...report.permissions.flatMap((rule) => [
    ...rule.allow.map((item) => ruleKey(rule.file, "allow", item)),
    ...rule.deny.map((item) => ruleKey(rule.file, "deny", item)),
  ]),
  ...report.unreadable.map(unreadableKey),
];

// 키 → 사람이 읽는 한 줄 (없어진 항목 안내용)
const labelOfKey = (key: string): string => {
  const [kind, a = "", b = "", c = "", d = ""] = key.split(SEP);
  return kind === "hook"
    ? `Hook ${b}${c ? ` · ${c}` : ""}: ${d}`
    : kind === "mcp"
      ? `MCP 서버 ${a}`
      : kind === "rule"
        ? `${b === "allow" ? "허용" : "거부"} ${c}`
        : `${a} 읽기 오류`;
};

// 지난번 신뢰한 뒤의 변화: 새로 생긴 항목 키 · 없어진 항목 안내
export type TrustChanges = { readonly added: ReadonlySet<string>; readonly removed: readonly string[] };

/**
 * 지난번 신뢰한 항목과 지금 보고서 비교 (목업 01-11 "지난번 이후 변경")
 * @param previous - 신뢰할 때 기억한 키
 */
export const trustChangesOf = (previous: readonly string[], report: TrustReport): TrustChanges => {
  const before = new Set(previous);
  const now = trustKeysOf(report);
  const current = new Set(now);
  return {
    added: new Set(now.filter((key) => !before.has(key))),
    removed: previous.filter((key) => !current.has(key)).map(labelOfKey),
  };
};

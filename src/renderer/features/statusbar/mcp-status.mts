import type { McpStatus } from "#shared/domain/agent.mts";

export type McpTone = "ok" | "busy" | "problem" | "off";

// SDK MCP 서버 상태 → 사람이 읽는 말·색
const STATUS: Readonly<Record<string, { readonly label: string; readonly tone: McpTone }>> = {
  connected: { label: "연결됨", tone: "ok" },
  pending: { label: "연결 중", tone: "busy" },
  failed: { label: "연결 실패", tone: "problem" },
  "needs-auth": { label: "인증 필요", tone: "problem" },
  disabled: { label: "꺼짐", tone: "off" },
};

export const mcpStatusOf = (status: string): { readonly label: string; readonly tone: McpTone } =>
  STATUS[status] ?? { label: status, tone: "problem" };

/**
 * 상태 바 MCP 항목: 서버 수와 손봐야 할 서버 수 (연결 실패·인증 필요)
 * @returns 서버가 없으면 null (항목 숨김)
 */
export const mcpSummary = (
  servers: readonly McpStatus[],
): { readonly count: number; readonly problems: number; readonly text: string } | null => {
  const problems = servers.filter((server) => mcpStatusOf(server.status).tone === "problem").length;
  return servers.length === 0
    ? null
    : {
        count: servers.length,
        problems,
        text: problems > 0 ? `MCP ${servers.length} · 문제 ${problems}` : `MCP ${servers.length}`,
      };
};

import { useState } from "react";
import type { McpStatus } from "#shared/domain/agent.mts";
import { Button } from "../../components/ui/Button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/Popover.tsx";
import { cn } from "../../lib/cn.mts";
import { useChatStore } from "../../stores/chat.mts";
import { Icon } from "../../theme/icons.tsx";
import { type McpTone, mcpStatusOf, mcpSummary } from "./mcp-status.mts";

const NO_SERVERS: readonly McpStatus[] = [];

const DOT: Readonly<Record<McpTone, string>> = {
  ok: "bg-success",
  busy: "bg-fg-tertiary",
  problem: "bg-warning",
  off: "bg-separator-strong",
};

/**
 * 상태 바 MCP 항목 (DS 11.24): 대화가 시작돼 서버 목록을 받으면 "MCP 2", 연결 실패·인증 필요가 있으면 경고색
 * 연결이 안 된 서버의 도구는 Claude가 쓸 수 없는데 알 길이 없었음
 */
type McpStatusItemProps = {
  // 서버 다시 연결 (목업 14-13): 실패하면 무엇이 왜 안 됐는지 문장, 성공하면 null
  readonly onReconnect?: (name: string) => Promise<string | null>;
};

export const McpStatusItem: React.FC<McpStatusItemProps> = ({ onReconnect }) => {
  // 같은 빈 배열을 돌려줘야 함: 매번 새 []면 스토어가 바뀐 것으로 보고 무한히 다시 그림
  const servers = useChatStore((state) => state.session?.mcp ?? NO_SERVERS);
  const summary = mcpSummary(servers);
  // 다시 연결 중인 서버 · 실패 문장 (서버 이름 → 문장)
  const [busy, setBusy] = useState<string | null>(null);
  const [failures, setFailures] = useState<Readonly<Record<string, string>>>({});
  const reconnect = async (name: string): Promise<void> => {
    setBusy(name);
    const failure = (await onReconnect?.(name)) ?? null;
    setBusy(null);
    setFailures((current) => ({
      ...Object.fromEntries(Object.entries(current).filter(([key]) => key !== name)),
      ...(failure ? { [name]: failure } : {}),
    }));
  };
  return summary ? (
    <Popover>
      <PopoverTrigger
        data-component="McpStatusItem"
        aria-label={`MCP 서버 ${summary.count}개${summary.problems > 0 ? `, 문제 ${summary.problems}개` : ""}`}
        className={cn(
          "flex h-full items-center gap-1 rounded-xs px-1 hover:bg-hover",
          summary.problems > 0 && "text-warning",
        )}
      >
        <Icon concept="mcpServer" size={12} />
        <span aria-hidden>{summary.text}</span>
      </PopoverTrigger>
      <PopoverContent data-component="McpPopover" aria-label="MCP 서버 상태">
        <p className="font-semibold">MCP 서버</p>
        <ul className="flex flex-col gap-1">
          {servers.map((server) => {
            const status = mcpStatusOf(server.status);
            return (
              <li key={server.name} data-mcp-server={server.name} className="flex flex-col gap-1">
                <span className="flex min-h-control-sm items-center gap-2">
                  <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT[status.tone])} />
                  <span className="min-w-0 flex-1 truncate font-mono text-code">{server.name}</span>
                  <span
                    className={cn("text-caption", status.tone === "problem" ? "text-warning" : "text-fg-secondary")}
                  >
                    {status.label}
                  </span>
                  {/* 실패·인증 필요는 막다른 길이 아니게 그 자리에서 다시 연결 (목업 14-13 — 늘 보이는 Secondary) */}
                  {status.tone === "problem" && onReconnect && (
                    <Button
                      size="sm"
                      loading={busy === server.name}
                      disabled={busy !== null}
                      onClick={() => void reconnect(server.name)}
                    >
                      다시 연결
                    </Button>
                  )}
                </span>
                {/* 원인 (다시 연결해 봤을 때 Claude Code가 알려 준 것) — 지어내지 않음 */}
                {status.tone === "problem" && (failures[server.name] ?? server.error) && (
                  <span data-component="McpFailure" role="alert" className="pl-4 text-caption text-fg-secondary">
                    {failures[server.name] ?? server.error}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        {summary.problems > 0 && (
          <p className="text-caption text-fg-secondary">
            연결되지 않은 서버의 도구는 Claude가 쓸 수 없습니다. 터미널에서 <code className="font-mono">claude</code>를
            실행해 <code className="font-mono">/mcp</code>로 확인하세요.
          </p>
        )}
      </PopoverContent>
    </Popover>
  ) : null;
};

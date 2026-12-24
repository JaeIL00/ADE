import { randomUUID } from "node:crypto";
// 가짜 SDK 메시지 만들기 (M0 녹화와 같은 형태)
type Msg = Record<string, unknown>;

export const initMessage = (sessionId: string, cwd: string, model: string, permissionMode = "default"): Msg => ({
  type: "system",
  subtype: "init",
  session_id: sessionId,
  // 실제 CLI처럼 지금 권한 모드 (설정 바 동기화)
  permissionMode,
  cwd,
  model,
  tools: ["Read", "Edit", "Write", "Bash", "Grep", "Glob"],
  slash_commands: ["compact", "review"],
  // E2E: ADE_FAKE_MCP(JSON 배열)로 MCP 서버 상태를 흉내 (없으면 서버 없음)
  mcp_servers: JSON.parse(process.env["ADE_FAKE_MCP"] ?? "[]") as unknown[],
  claude_code_version: "fake",
});

// 보낸 메시지의 진행 알림 (실제 CLI: queued → started → completed)
export const lifecycleMessage = (id: string, state: "queued" | "started" | "completed"): Msg => ({
  type: "command_lifecycle",
  command_uuid: id,
  state,
});

const stream = (event: Msg): Msg => ({ type: "stream_event", event, parent_tool_use_id: null });

// 스트림 블록 하나 (시작 → 조각들 → 끝)
export const streamBlock = (
  messageId: string,
  index: number,
  kind: "text" | "thinking",
  chunks: readonly string[],
): readonly Msg[] => [
  stream({ type: "content_block_start", index, content_block: { type: kind } }),
  ...chunks.map((chunk) =>
    stream({
      type: "content_block_delta",
      index,
      delta: kind === "text" ? { type: "text_delta", text: chunk } : { type: "thinking_delta", thinking: chunk },
    }),
  ),
  stream({ type: "content_block_stop", index }),
];

export const messageStart = (messageId: string): Msg => stream({ type: "message_start", message: { id: messageId } });

// uuid: 대화 체인 항목 id (되감기 지점 기록용)
export const assistantMessage = (messageId: string, content: readonly Msg[]): Msg => ({
  type: "assistant",
  uuid: randomUUID(),
  message: { id: messageId, role: "assistant", content },
  parent_tool_use_id: null,
});

export const toolUse = (id: string, name: string, input: Msg): Msg => ({ type: "tool_use", id, name, input });

export const toolResult = (toolUseId: string, content: string, isError = false): Msg => ({
  type: "user",
  uuid: randomUUID(),
  message: {
    role: "user",
    content: [{ type: "tool_result", tool_use_id: toolUseId, content, ...(isError ? { is_error: true } : {}) }],
  },
  parent_tool_use_id: null,
});

// 이미지가 실린 도구 결과 (스크린샷 MCP·이미지 Read)
export const imageToolResult = (toolUseId: string, caption: string, png: string): Msg => ({
  type: "user",
  uuid: randomUUID(),
  message: {
    role: "user",
    content: [
      {
        type: "tool_result",
        tool_use_id: toolUseId,
        content: [
          { type: "text", text: caption },
          { type: "image", source: { type: "base64", media_type: "image/png", data: png } },
        ],
      },
    ],
  },
  parent_tool_use_id: null,
});

// thinking 추정 토큰 (SDK thinking_tokens: 블록마다 0부터)
export const thinkingTokens = (estimated: number): Msg => ({
  type: "system",
  subtype: "thinking_tokens",
  estimated_tokens: estimated,
});

// utilization·status: 사용량 표시 시나리오(M5-01)용
export const rateLimit = (utilization = 0.42, status = "allowed", resetsAt = 1_900_000_000): Msg => ({
  type: "rate_limit_event",
  rate_limit_info: {
    status,
    rateLimitType: "five_hour",
    unifiedWindows: {
      five_hour: { utilization, resetsAt },
      seven_day: { utilization: 0.1, resetsAt: 1_900_500_000 },
    },
  },
});

// 실제 SDK처럼 result.total_cost_usd는 세션 누적 (턴마다 $0.015 증가)
const session = { cost: 0 };

export const resultMessage = (text: string | null, ending: "completed" | "interrupted" = "completed"): Msg =>
  ending === "completed"
    ? {
        type: "result",
        subtype: "success",
        is_error: false,
        result: text,
        terminal_reason: "completed",
        duration_ms: 4_200,
        usage: {
          input_tokens: 120,
          output_tokens: 48,
          iterations: [{ input_tokens: 120, cache_read_input_tokens: 29_880, cache_creation_input_tokens: 0 }],
        },
        modelUsage: { "claude-opus-5-5": { contextWindow: 200_000 } },
        total_cost_usd: (session.cost += 0.015),
      }
    : {
        type: "result",
        subtype: "error_during_execution",
        is_error: true,
        result: null,
        terminal_reason: "aborted_tools",
        usage: {},
        total_cost_usd: 0,
      };

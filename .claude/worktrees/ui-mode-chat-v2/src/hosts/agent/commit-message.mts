import {
  COMMIT_SCHEMA,
  type CommitMessage,
  buildCommitPrompt,
  parseCommitOutput,
  partialCommitText,
  truncateDiff,
} from "#shared/domain/commit-message.mts";
import { type IpcResult, ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import { forEachAsync } from "./async-iter.mts";
import { withoutApiKey } from "./sdk-adapter.mts";

// 일회성 query (문자열 프롬프트, 테스트·E2E에서 가짜로 대체)
// close: 끝나거나 실패한 뒤 CLI 프로세스를 바로 정리 (SDK Query.close)
export type OneShotQuery = (params: {
  prompt: string;
  options: Record<string, unknown>;
}) => AsyncIterable<unknown> & { readonly close?: () => void };

export type CommitMessageDeps = {
  readonly query: OneShotQuery;
  readonly cliPath: () => Promise<string | null>;
  readonly env: Readonly<Record<string, string | undefined>>;
  // 생성 중 지금까지의 텍스트 (입력창 스트리밍, DS 11.13)
  readonly onPartial?: (text: string) => void;
};

export type CommitMessageRequest = {
  readonly cwd: string;
  readonly diff: string;
  readonly stat: string;
  readonly recent: readonly string[];
  readonly model: string;
  readonly rules: string;
};

// 구조화 출력 도구 입력의 JSON 조각 (다른 메시지는 null)
const jsonChunkOf = (message: unknown): string | null => {
  const m = message as
    { type?: unknown; event?: { type?: unknown; delta?: { type?: unknown; partial_json?: unknown } } } | undefined;
  const delta = m?.type === "stream_event" && m.event?.type === "content_block_delta" ? m.event.delta : undefined;
  return delta?.type === "input_json_delta" && typeof delta.partial_json === "string" ? delta.partial_json : null;
};

// 반복자를 끝까지 읽고 마지막 result 메시지, 도중의 JSON 조각은 누적해 알림
const lastResult = async (iterator: AsyncIterator<unknown>, onPartial: (text: string) => void): Promise<unknown> => {
  const state: { found: unknown; json: string } = { found: null, json: "" };
  await forEachAsync(iterator, (value) => {
    const chunk = jsonChunkOf(value);
    state.json = chunk ? state.json + chunk : state.json;
    const text = chunk ? partialCommitText(state.json) : "";
    text && onPartial(text);
    (value as { type?: unknown } | undefined)?.type === "result" && (state.found = value);
  });
  return state.found;
};

/**
 * 커밋 메시지 생성 (M4-05, CM-02): 메인 대화와 분리된 일회성 호출
 * 도구 없음·세션 저장 안 함·사용자 설정 안 읽음·구조화 출력 (M0-S8)
 * 모델이 첫 턴에 글로 답하면 구조화 출력은 다음 턴에 나오므로 1턴으로 막으면 자주 실패함 (S14)
 */
export const generateCommitMessage = async (
  deps: CommitMessageDeps,
  request: CommitMessageRequest,
): Promise<IpcResult<CommitMessage>> => {
  const cliPath = await deps.cliPath();
  const prompt = buildCommitPrompt({
    diff: truncateDiff(request.diff, request.stat),
    recent: request.recent,
    rules: request.rules,
  });
  const stream = deps.query({
    prompt,
    options: {
      cwd: request.cwd,
      model: request.model,
      maxTurns: 3,
      tools: [],
      settingSources: [],
      persistSession: false,
      includePartialMessages: true,
      outputFormat: { type: "json_schema", schema: COMMIT_SCHEMA },
      env: withoutApiKey(deps.env),
      ...(cliPath ? { pathToClaudeCodeExecutable: cliPath } : {}),
    },
  });
  const notify = deps.onPartial ?? (() => undefined);
  const result = await lastResult(stream[Symbol.asyncIterator](), notify).catch((error: unknown) => ({
    type: "result",
    is_error: true,
    result: String(error),
  }));
  stream.close?.();
  const value = result as { is_error?: unknown; result?: unknown; structured_output?: unknown } | null;
  const message = parseCommitOutput(value?.structured_output);
  return message
    ? ok(message)
    : err(
        ipcError(
          "HANDLER_FAILED",
          `커밋 메시지를 만들지 못했습니다. ${typeof value?.result === "string" && value.result ? value.result.slice(0, 200) : "응답 형식이 올바르지 않습니다."} 직접 입력하거나 다시 시도하세요.`,
        ),
      );
};

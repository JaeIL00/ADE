import type { AgentEvent, TurnUsage } from "#shared/domain/agent.mts";
import type { ProjectPath, TurnId } from "#shared/domain/brand.mts";
import type { PromptEntry, ReplayItem, ReplayPage, ReplayRange } from "#shared/domain/replay.mts";
import { type AdapterState, adapt, createAdapterState } from "./sdk-adapter.mts";
import type { StoredMessage } from "./sessions.mts";

type Json = Record<string, unknown>;

const ZERO_USAGE: TurnUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 };

// 화면에 보이지 않는 CLI 내부 사용자 메시지 (명령 출력, 중단 표시 등)
const HIDDEN_PREFIXES = ["<command-", "<local-command-", "<system-reminder>", "[Request interrupted", "Caveat:"];

const obj = (value: unknown): Json => (value && typeof value === "object" ? (value as Json) : {});

// 대화 압축 뒤 CLI가 남기는 요약 (사용자 메시지로 저장됨, isCompactSummary): 말풍선이 아니라 압축 구분선으로
const COMPACT_SUMMARY_PREFIX = "This session is being continued from a previous conversation";
const compactSummary = (message: StoredMessage): boolean =>
  rawText(message)?.trim().startsWith(COMPACT_SUMMARY_PREFIX) === true;

// 사용자 메시지 원문 (tool_result만 있는 메시지·하위 에이전트 메시지는 null)
const rawText = (message: StoredMessage): string | null => {
  const content = obj(message.message)["content"];
  return message.type !== "user" || message.parent_tool_use_id !== null
    ? null
    : typeof content === "string"
      ? content
      : Array.isArray(content)
        ? content
            .map(obj)
            .filter((block) => block["type"] === "text")
            .map((block) => (typeof block["text"] === "string" ? block["text"] : ""))
            .join("\n")
        : null;
};

// 슬래시 명령 (CLI가 <command-name>·<command-args> 태그로 저장): 보낸 그대로 "/이름 인자"
// 리뷰 스킬로 시작한 대화(검수·수정 버튼)도 지난 대화를 열면 같게 판정되도록
const slashCommandText = (text: string): string | null => {
  const name = /<command-name>(\/[^<\s]+)<\/command-name>/.exec(text)?.[1];
  const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1]?.trim() ?? "";
  return name ? (args ? `${name} ${args}` : name) : null;
};

// 사용자 프롬프트 본문 (tool_result만 있는 메시지·하위 에이전트 메시지는 null)
export const promptText = (message: StoredMessage): string | null => {
  const trimmed = rawText(message)?.trim() ?? "";
  return trimmed === "" || compactSummary(message)
    ? null
    : trimmed.startsWith("<command-")
      ? slashCommandText(trimmed)
      : HIDDEN_PREFIXES.some((prefix) => trimmed.startsWith(prefix))
        ? null
        : trimmed;
};

// 재구성 중의 상태 (함수 안에서만 쓰는 누적값, ADR 0002): 줄마다 항목 전체를 복사하지 않음
type ReplayState = { adapter: AdapterState; readonly items: ReplayItem[] };

const eventItems = (events: readonly AgentEvent[]): readonly ReplayItem[] =>
  // 지난 작업 목록은 현재 상태가 아니므로 버림
  events.filter((event) => event.type !== "todo.update").map((event) => ({ kind: "event", event }));

// 진행 중인 지난 턴을 닫음 (JSONL에는 result가 없어 사용량은 0)
const closeTurn = (state: ReplayState): void => {
  const turnId = state.adapter.turnId;
  turnId &&
    state.items.push({
      kind: "event",
      event: {
        type: "turn.end",
        turnId,
        ending: "completed",
        resultText: null,
        usage: ZERO_USAGE,
        costUsd: 0,
        touchedPaths: [...state.adapter.touched] as ProjectPath[],
      },
    });
  state.adapter = turnId ? { ...state.adapter, turnId: null } : state.adapter;
};

// 새 지난 턴 시작 (턴 id는 이어지는 실시간 턴 turn-N과 겹치지 않게 past-N)
const openTurn = (state: ReplayState, text: string, uuid: string): void => {
  closeTurn(state);
  const turn = state.adapter.turn + 1;
  const turnId = `past-${turn}` as TurnId;
  state.adapter = { ...state.adapter, turn, turnId, touched: new Set(), pendingChanges: new Map() };
  state.items.push(
    { kind: "prompt", text, uuid },
    { kind: "event", event: { type: "turn.start", turnId, origin: "user" } },
  );
};

// JSONL은 한 API 메시지를 블록마다 한 줄로 나눠 저장 → 줄 uuid를 메시지 id로 써서 블록 id 충돌 방지
const withLineId = (message: StoredMessage): unknown =>
  message.type === "assistant" ? { ...message, message: { ...obj(message.message), id: message.uuid } } : message;

/**
 * 저장된 대화 메시지를 채팅 화면 이벤트로 재구성 (M3-03, M2-02 어댑터 재사용)
 * @param messages - SDK getSessionMessages 결과 (시간 순)
 * @param cwd - 프로젝트 루트 (변경 파일 경로 기준)
 */
export const replaySession = (messages: readonly StoredMessage[], cwd: string): readonly ReplayItem[] => {
  const state: ReplayState = { adapter: createAdapterState(cwd), items: [] };
  messages.forEach((message) => {
    // 압축 요약: 앞 턴 끝에 구분선 (토큰 수는 저장되지 않아 모름)
    compactSummary(message) &&
      state.items.push({
        kind: "event",
        event: { type: "context.compacted", trigger: "auto", preTokens: null, postTokens: null },
      });
    const prompt = promptText(message);
    prompt !== null && openTurn(state, prompt, message.uuid);
    const result = prompt === null && state.adapter.turnId ? adapt(state.adapter, withLineId(message), 0) : null;
    state.adapter = result ? result.state : state.adapter;
    result && state.items.push(...eventItems(result.events));
  });
  closeTurn(state);
  return state.items;
};

// 프롬프트 목록 앞부분만 (목록 표시용)
const PROMPT_PREVIEW = 120;

// 턴 범위 [from, to) 계산: 기준 턴을 못 찾으면 빈 범위
const rangeOf = (
  uuids: readonly (string | undefined)[],
  range: ReplayRange | undefined,
): { readonly from: number; readonly to: number } => {
  const total = uuids.length;
  const anchor =
    range && "last" in range ? -1 : range ? uuids.indexOf("before" in range ? range.before : range.around) : -1;
  return !range
    ? { from: 0, to: total }
    : "last" in range
      ? { from: Math.max(0, total - range.last), to: total }
      : anchor < 0
        ? { from: total, to: total }
        : "before" in range
          ? { from: Math.max(0, anchor - range.limit), to: anchor }
          : (() => {
              const from = Math.min(
                Math.max(0, anchor - Math.floor(range.limit / 2)),
                Math.max(0, total - range.limit),
              );
              return { from, to: Math.min(total, from + range.limit) };
            })();
};

/**
 * 재구성 결과에서 턴 범위만 (긴 대화 숨김): 프롬프트 항목이 턴의 시작
 * @param range - 생략하면 전체
 * @returns 범위 밖 앞뒤 턴 수 포함. 기준 턴을 못 찾으면 items가 빈 배열
 */
export const pageReplay = (items: readonly ReplayItem[], range?: ReplayRange): ReplayPage => {
  const starts = items.flatMap((item, index) => (item.kind === "prompt" ? [index] : []));
  const uuids = starts.map((start) => {
    const item = items[start];
    return item?.kind === "prompt" ? item.uuid : undefined;
  });
  const { from, to } = rangeOf(uuids, range);
  const first = items[starts[0] ?? -1];
  return {
    items: from < to ? items.slice(starts[from], starts[to] ?? items.length) : [],
    before: from,
    after: uuids.length - to,
    total: uuids.length,
    firstPrompt: first?.kind === "prompt" ? first.text : null,
  };
};

/**
 * 세션의 프롬프트 목록 (긴 대화 탐색): 재구성 없이 사용자 메시지만 훑음
 * @returns turn은 재구성 턴 순번 (replaySession과 같은 기준)
 */
export const promptList = (messages: readonly StoredMessage[]): readonly PromptEntry[] =>
  messages
    .flatMap((message) => {
      const text = promptText(message);
      return text === null ? [] : [{ uuid: message.uuid, text: text.slice(0, PROMPT_PREVIEW) }];
    })
    .map((entry, turn) => ({ ...entry, turn }));

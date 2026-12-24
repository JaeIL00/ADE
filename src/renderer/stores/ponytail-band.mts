import type { AgentEvent } from "#shared/domain/agent.mts";
import type { ToolCall } from "#shared/domain/tool.mts";
import type { PonytailLevel } from "#shared/domain/ponytail.mts";
import { NO_TOKENS, isCode, isTestCommand, testCounts } from "#shared/vendor/ponytail/metrics.mts";
import type { Tests, Tokens } from "#shared/vendor/ponytail/types.mts";

/**
 * 탭(대화)의 작업 띠 누적값 (PT-15·16, ponytail band/register.tsx의 Band 중 ADE가 세는 것)
 * 긴 대화 숨김으로 지난 턴이 store에서 빠져도 이어 셈
 */
export type PonytailBand = {
  // 이 세션의 ponytail 훅이 확정한 레벨 (PT-09). 세션 전·훅 출력 없음이면 null
  readonly level: PonytailLevel | null;
  readonly spent: number;
  readonly turns: number;
  // 최근 20턴 비용 (스파크라인·직전 턴)
  readonly turnCosts: readonly number[];
  readonly busyMs: number;
  readonly tokens: Tokens;
  readonly tests: Tests;
  // 재사용·새 정의·중복 의심·열린 호출자 (PT-17·18, Host가 센 세션 누적값)
  readonly reused: number;
  readonly created: number;
  readonly dupes: readonly { readonly name: string; readonly like: string }[];
  readonly openCallers: readonly string[];
};

export const initialBand: PonytailBand = {
  level: null,
  spent: 0,
  turns: 0,
  turnCosts: [],
  busyMs: 0,
  tokens: NO_TOKENS,
  tests: { state: "none" },
  reused: 0,
  created: 0,
  dupes: [],
  openCallers: [],
};

/**
 * 이벤트 하나 → 띠 누적값 (바뀔 것이 없으면 같은 객체)
 * @param toolOf - 결과가 온 도구의 호출 (store의 턴에서 찾음)
 */
export const nextBand = (
  band: PonytailBand,
  event: AgentEvent,
  toolOf: (id: string) => ToolCall | null,
): PonytailBand => {
  const tool = event.type === "tool.result" ? toolOf(event.toolUseId) : null;
  const ran = event.type === "tool.result" && tool?.kind === "bash" && !tool.background && isTestCommand(tool.command);
  const edited =
    event.type === "tool.result" &&
    !event.result.isError &&
    (tool?.kind === "edit" || tool?.kind === "write") &&
    isCode(tool.path);
  return event.type === "ponytail.level"
    ? { ...band, level: event.level }
    : event.type === "ponytail.metrics"
      ? { ...band, reused: event.reused, created: event.created, dupes: event.dupes, openCallers: event.openCallers }
      : event.type === "turn.end"
        ? {
            ...band,
            spent: band.spent + event.costUsd,
            turns: band.turns + 1,
            turnCosts: [...band.turnCosts, event.costUsd].slice(-20),
            busyMs: band.busyMs + (event.durationMs ?? 0),
            tokens: {
              input: band.tokens.input + event.usage.inputTokens,
              output: band.tokens.output + event.usage.outputTokens,
              cacheRead: band.tokens.cacheRead + event.usage.cacheReadTokens,
              cacheWrite: band.tokens.cacheWrite + event.usage.cacheCreationTokens,
            },
          }
        : event.type === "tool.result" && ran
          ? {
              ...band,
              // vitest "Test Files  3 passed"·jest "Test Suites: 3 passed" 줄은 파일 수라 빼고 셈 (원본 testCounts는 첫 일치를 테스트 수로 읽음)
              tests: {
                state: event.result.isError ? "fail" : "pass",
                ...testCounts(event.result.text.replace(/^\s*Test (?:Files|Suites):?\s.*$/gm, "")),
              },
            }
          : edited && band.tests.state !== "none"
            ? { ...band, tests: { ...band.tests, state: "stale" } }
            : band;
};

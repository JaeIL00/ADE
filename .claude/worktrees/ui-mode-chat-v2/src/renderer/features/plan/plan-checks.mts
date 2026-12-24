import { FINISH_STEPS, FINISH_STEP_TEXT, type Plan, type PlanChecks, type StepId } from "#shared/domain/plan.mts";
import { relativeTimeText } from "#shared/domain/time-text.mts";
import type { WorkspaceClient } from "../../queries/fs.mts";
import { useChatCommands } from "../../stores/chat-actions.mts";
import { type WorkspaceScope, chatScopeFor } from "../../stores/scope.mts";
import { activateChatTab } from "../chat-tabs/chat-tabs.mts";
import { openPlanChat } from "./plan-chat.mts";

// 검증 행·Git 패널 [로컬 검증] (목업 24-09·24-10b): 검사는 Host가 직접 돌림 (채팅 없음, 자동 실행 없음)

// 상한은 checks.run 입력과 같음
const MAX_COMMANDS = 10;

// 검사 명령: 저장소 설정 뒤에 이 계획에만 더한 것 (중복 빼고 10개까지)
export const checkCommandsOf = (configured: readonly string[], extra: readonly string[]): readonly string[] =>
  [...new Set([...configured, ...extra])].slice(0, MAX_COMMANDS);

/**
 * 검사 명령을 Host에서 차례로 실행
 * @returns 명령이 없거나 실패하면 null
 */
export const runPlanChecks = async (
  client: WorkspaceClient,
  commands: readonly string[],
): Promise<PlanChecks | null> => {
  // 명령마다 Host 한도(10분)가 있어 요청 자체에는 한도를 두지 않음
  const result =
    commands.length > 0
      ? await client.request("checks.run", { commands: [...commands].slice(0, MAX_COMMANDS) }, { timeoutMs: null })
      : null;
  return result?.ok ? result.value : null;
};

export type CheckLineState = "running" | "passed" | "failed" | "stale";
export type CheckLine = {
  readonly command: string;
  readonly state: CheckLineState;
  readonly text: string;
  // 실패한 명령의 출력 끝부분 (그 밖은 null)
  readonly tail: string | null;
};
export type CheckRow = {
  readonly lines: readonly CheckLine[];
  // 계획표 검증 행: "typecheck 통과 · lint 실패 · 방금"
  readonly summary: string;
  // Git 패널 한 줄: 실패만 "lint 실패 · 방금"
  readonly brief: string;
  readonly tone: "info" | "success" | "danger" | "muted";
};

// 요약 글자 색 (상태는 글자+색)
export const CHECK_TONE_CLASS: Record<CheckRow["tone"], string> = {
  info: "text-info",
  success: "text-success",
  danger: "text-danger",
  muted: "text-fg-tertiary",
};

const LINE_TEXT: Record<CheckLineState, string> = {
  running: "실행 중",
  passed: "통과",
  failed: "실패",
  stale: "변경 전 결과",
};

// 패키지 스크립트 명령은 스크립트 이름만 ("npm run lint" → "lint"), 그 밖은 명령 그대로
const shortOf = (command: string): string =>
  /^(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?([^\s-]\S*)/.exec(command)?.[1] ?? command;

/**
 * 검증 행 표시: 명령마다 상태 글자 + 요약 한 줄
 * @param tree - 지금 작업 트리 지문 (검사한 트리와 다르면 변경 전 결과)
 * @param running - 지금 돌리는 명령 (쉬는 중이면 null)
 */
export const checkRowOf = (
  checks: PlanChecks | null,
  tree: string | null,
  running: readonly string[] | null,
  now: number,
): CheckRow => {
  // 지문을 못 읽었으면(null) 같아 보여도 지금 것이라 할 수 없음
  const unknown = checks !== null && (checks.tree === null || tree === null);
  const stale = unknown || checks?.tree !== tree;
  const failed = checks?.results.filter((result) => !result.passed) ?? [];
  const when = unknown ? "변경 여부를 알 수 없어요" : stale ? "변경 전 결과" : relativeTimeText(checks?.at ?? now, now);
  return running
    ? {
        lines: running.map((command) => ({ command, state: "running", text: LINE_TEXT.running, tail: null })),
        summary: LINE_TEXT.running,
        brief: LINE_TEXT.running,
        tone: "info",
      }
    : !checks
      ? { lines: [], summary: "아직", brief: "아직", tone: "muted" }
      : {
          lines: checks.results.map((result) => {
            const state: CheckLineState = stale ? "stale" : result.passed ? "passed" : "failed";
            return { command: result.command, state, text: LINE_TEXT[state], tail: result.passed ? null : result.tail };
          }),
          summary: [
            ...checks.results.map((result) => `${shortOf(result.command)} ${result.passed ? "통과" : "실패"}`),
            when,
          ].join(" · "),
          brief: `${failed.length ? `${failed.map((result) => shortOf(result.command)).join(", ")} 실패` : "모두 통과"} · ${when}`,
          tone: stale ? "muted" : failed.length ? "danger" : "success",
        };
};

/**
 * 고치기 요청을 새 채팅으로 보낼 때 붙일 단계: 마지막으로 진행·끝인 사용자 단계, 없으면 마무리 검증
 */
export const fixStepOf = (plan: Plan): { readonly step: StepId; readonly label: string } => {
  const step = plan.steps.findLast((s) => s.status === "active" || s.status === "done");
  return step
    ? { step: step.id, label: `${plan.steps.indexOf(step) + 1} ${step.name}` }
    : { step: "verify", label: FINISH_STEP_TEXT.verify };
};

/**
 * 고치기 요청을 보낼 수 있는 기존 채팅: 탭이 열린 붙은 채팅 (리뷰 채팅은 고치는 곳이 아니라 뺌)
 * 번호는 계획표 단계 행과 같은 plan.chats 순서
 */
export const attachedChatsOf = (
  plan: Plan,
  openTabs: readonly string[],
): readonly { readonly tab: string; readonly label: string }[] =>
  plan.chats
    .map((chat, n) => ({ chat, n }))
    .filter(({ chat }) => openTabs.includes(chat.tab) && chat.step !== "review")
    .map(({ chat, n }) => {
      const step = plan.steps.find((s) => s.id === chat.step);
      const finish = FINISH_STEPS.find((f) => f === chat.step);
      const where = step ? `${plan.steps.indexOf(step) + 1} ${step.name}` : finish ? FINISH_STEP_TEXT[finish] : "";
      return { tab: chat.tab, label: `채팅 ${n + 1}${where ? ` · ${where}` : ""}` };
    });

/**
 * 고치기 요청 보내기: 새 채팅(단계에 붙임) 또는 이미 붙은 채팅 탭
 * @returns 보내지 못하면 false (연결 안 됨)
 */
export const sendCheckFix = async (
  scope: WorkspaceScope,
  key: string,
  target: { readonly step: StepId } | { readonly tab: string },
  text: string,
): Promise<boolean> => {
  const commands =
    "step" in target
      ? ((await openPlanChat(scope, key, target.step, "step"))?.commands ?? null)
      : useChatCommands.of(chatScopeFor(scope, target.tab)).getState().commands;
  "tab" in target && commands && activateChatTab(scope, target.tab);
  commands && (await commands.send(text));
  return commands !== null;
};

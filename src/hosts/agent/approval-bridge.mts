import type { AgentEvent, ApprovalDecision } from "#shared/domain/agent.mts";
import type { RequestId, ToolUseId } from "#shared/domain/brand.mts";
import { type QuestionAnswer, SKIPPED_MESSAGE, parseQuestions } from "#shared/domain/question.mts";
import { toToolCall } from "#shared/domain/tool.mts";
import { riskOf } from "./risk.mts";
import { alwaysScopeOf } from "#shared/domain/permission-rules.mts";

export type CanUseToolResult =
  | { behavior: "allow"; updatedInput?: Record<string, unknown>; updatedPermissions?: unknown[] }
  | { behavior: "deny"; message: string; interrupt?: boolean };

export type CanUseToolOptions = {
  signal: AbortSignal;
  toolUseID?: string;
  title?: string;
  displayName?: string;
  decisionReason?: string;
  suggestions?: unknown[];
  // CLI 안전 힌트: 한 키로 승인되면 안 됨 · "항상 허용"을 보이면 안 됨
  defaultToNo?: boolean;
  suppressAlwaysAllowRule?: boolean;
};

export type CanUseTool = (
  toolName: string,
  input: Record<string, unknown>,
  options: CanUseToolOptions,
) => Promise<CanUseToolResult>;

// question: AskUserQuestion (답을 updatedInput.answers로 돌려줌, M0-S15)
type Pending = {
  readonly kind: "approval" | "question";
  readonly resolve: (result: CanUseToolResult) => void;
  readonly suggestions: readonly unknown[];
  readonly input: Record<string, unknown>;
};

export type ApprovalBridgeDeps = {
  readonly emit: (event: AgentEvent) => void;
  readonly newId: () => string;
  // 보호 브랜치면 이름, 아니면 null (첫 Edit/Write 승인에만 조회, GT-14)
  readonly protectedBranch: () => Promise<string | null>;
  // Write 대상이 이미 있는지 (덮어쓰기 경고), 없으면 확인하지 않음
  readonly fileExists?: (path: string) => Promise<boolean>;
  // "이 대화에서 항상 허용"으로 SDK에 넘긴 권한 갱신 (세션 규칙 목록용)
  readonly onSessionGrant?: (updates: readonly unknown[]) => void;
};

const SWITCH_REASON = "대화가 바뀌어 승인 요청이 취소되었습니다.";
const ABORTED: CanUseToolResult = { behavior: "deny", message: "사용자가 중단했습니다.", interrupt: true };

const cancelledEvent = (entry: Pending, requestId: RequestId): AgentEvent =>
  entry.kind === "question" ? { type: "question.cancelled", requestId } : { type: "approval.cancelled", requestId };

/**
 * 권한 승인 브리지 (M2-05, PM-01·02·04): SDK canUseTool ↔ approval.request / 응답
 * AskUserQuestion은 승인 대신 question.request → 사용자 답 (권한 모드와 상관없이 호출됨, M0-S15)
 * 여러 건이 동시에 대기할 수 있고, 중단(abort)·세션 종료 시 카드를 닫고 거부로 응답
 */
export const createApprovalBridge = (deps: ApprovalBridgeDeps) => {
  const pending = new Map<RequestId, Pending>();
  // 첫 변경 도구에서 시작한 브랜치 조회 (모든 요청이 같은 Promise를 기다려 카드 순서 유지)
  const branch: { check: Promise<string | null> | null } = { check: null };

  // 대기 등록: 중단되면 카드를 닫고 거부
  const wait = (
    kind: Pending["kind"],
    input: Record<string, unknown>,
    options: CanUseToolOptions,
    request: (requestId: RequestId) => AgentEvent,
  ): Promise<CanUseToolResult> =>
    // 승인 준비(await) 중 이미 중단됐으면 abort 이벤트가 다시 오지 않으므로 카드 없이 바로 거부
    options.signal.aborted
      ? Promise.resolve(ABORTED)
      : new Promise<CanUseToolResult>((resolve) => {
          const requestId = deps.newId() as RequestId;
          const settle = (result: CanUseToolResult): void => {
            pending.delete(requestId) && resolve(result);
          };
          const entry: Pending = { kind, resolve: settle, suggestions: options.suggestions ?? [], input };
          pending.set(requestId, entry);
          options.signal.addEventListener("abort", () => {
            pending.has(requestId) && deps.emit(cancelledEvent(entry, requestId));
            settle(ABORTED);
          });
          deps.emit(request(requestId));
        });

  const approve: CanUseTool = async (toolName, input, options) => {
    const tool = toToolCall(toolName, input);
    const changes = tool.kind === "edit" || tool.kind === "write";
    // 세션에서 첫 변경 도구 승인에만 보호 브랜치 경고
    const first = changes && branch.check === null;
    first && (branch.check = deps.protectedBranch().catch(() => null));
    const found = await (branch.check ?? Promise.resolve(null));
    const protectedBranch = first ? found : null;
    const overwrite = tool.kind === "write" && (await deps.fileExists?.(tool.path).catch(() => false)) === true;
    const risk = riskOf(tool);
    // R3와 CLI가 막은 요청은 "항상 허용" 규칙을 남기지 않음: 제안을 버려 respond가 이번만 허용하게 (화면 판단에만 기대지 않음)
    const guarded =
      risk === "R3" || options.suppressAlwaysAllowRule === true ? { ...options, suggestions: [] } : options;
    return wait("approval", input, guarded, (requestId) => ({
      type: "approval.request",
      requestId,
      toolUseId: (options.toolUseID ?? null) as ToolUseId | null,
      tool,
      risk,
      title: options.title ?? null,
      displayName: options.displayName ?? null,
      reason: options.decisionReason ?? null,
      ...(protectedBranch ? { protectedBranch } : {}),
      ...(overwrite ? { overwrite: true as const } : {}),
      ...(options.defaultToNo === true ? { defaultToNo: true as const } : {}),
      always: alwaysScopeOf(guarded.suggestions ?? []),
    }));
  };

  const canUseTool: CanUseTool = async (toolName, input, options) => {
    const questions = toolName === "AskUserQuestion" ? parseQuestions(input) : [];
    return questions.length > 0
      ? wait("question", input, options, (requestId) => ({
          type: "question.request",
          requestId,
          toolUseId: (options.toolUseID ?? null) as ToolUseId | null,
          questions,
        }))
      : approve(toolName, input, options);
  };

  return {
    canUseTool,
    /** 사용자 응답 → SDK. 이미 끝난 요청이면 false */
    respond: (requestId: RequestId, decision: ApprovalDecision): boolean => {
      const found = pending.get(requestId);
      const entry = found?.kind === "approval" ? found : undefined;
      entry?.resolve(
        decision.behavior === "deny"
          ? { behavior: "deny", message: decision.message }
          : decision.scope === "session" && entry.suggestions.length > 0
            ? { behavior: "allow", updatedPermissions: [...entry.suggestions] }
            : { behavior: "allow" },
      );
      entry &&
        decision.behavior !== "deny" &&
        decision.scope === "session" &&
        entry.suggestions.length > 0 &&
        deps.onSessionGrant?.(entry.suggestions);
      return entry !== undefined;
    },
    /**
     * 질문 답 → SDK (원래 입력 + answers). skip이면 거부로 알려 Claude가 질문 없이 진행
     * @returns 이미 끝난 질문이면 false
     */
    answer: (requestId: RequestId, answer: QuestionAnswer | { readonly skip: true }): boolean => {
      const found = pending.get(requestId);
      const entry = found?.kind === "question" ? found : undefined;
      entry?.resolve(
        "skip" in answer
          ? { behavior: "deny", message: SKIPPED_MESSAGE }
          : {
              behavior: "allow",
              updatedInput: {
                ...entry.input,
                answers: { ...answer.answers },
                ...(answer.annotations ? { annotations: { ...answer.annotations } } : {}),
              },
            },
      );
      return entry !== undefined;
    },
    /** 세션 전환·종료: 대기 중인 승인·질문을 모두 취소 */
    cancelAll: (): void => {
      [...pending.entries()].forEach(([requestId, entry]) => {
        deps.emit(cancelledEvent(entry, requestId));
        entry.resolve({ behavior: "deny", message: SWITCH_REASON, interrupt: true });
      });
    },
    pendingCount: (): number => pending.size,
  };
};

export type ApprovalBridge = ReturnType<typeof createApprovalBridge>;

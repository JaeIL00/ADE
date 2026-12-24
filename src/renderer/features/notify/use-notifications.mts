import { useEffect } from "react";
import { onScopeEvent } from "../../ipc/main-events.mts";
import type { ToolCall } from "#shared/domain/tool.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { type ChatApproval, type ChatQuestion, useChatStore } from "../../stores/chat.mts";
import { useComposerFocus } from "../../stores/composer-focus.mts";
import { useChatScope } from "../../stores/scope.mts";
import { activateChatTab } from "../chat-tabs/chat-tabs.mts";
import { describeTool } from "../chat/tool-summary.mts";
import { ownWording } from "../chat/approval-wording.mts";
import { focusPendingDecision } from "../chat/chat-focus.mts";
import type { TurnEnding } from "#shared/domain/agent.mts";
import { projectNameOf } from "../start/start-model.mts";

// 알림 본문: 승인할 도구 한 줄. 명령은 판단에 필요한 명령 자체, 그 밖은 도구 줄과 같은 말 (내부 도구 ID를 보이지 않음)
// 앱 문구로 설명되는 도구는 한국어 요약, MCP·모르는 도구는 SDK 원문이 더 구체적 (승인 카드와 같은 기준)
// 경로는 프로젝트 기준 (제목에 프로젝트 이름이 있으므로)
export const approvalBody = (approval: Pick<ChatApproval, "title" | "tool">, root?: string): string =>
  ownWording(approval.tool) ? toolBody(approval.tool, root) : (approval.title ?? toolBody(approval.tool, root));

const toolBody = (tool: ToolCall, root?: string): string => {
  const { verb, target } = describeTool(tool, root);
  return tool.kind === "bash" ? `명령 실행: ${tool.command}` : target ? `${verb} · ${target}` : verb;
};

/**
 * 승인 알림 (목업 06-07): 제목 "승인 필요 · 프로젝트 이름", 여러 건이면 "승인 대기 N건 · 프로젝트"
 * 본문은 지금 결정할 승인(호출 순서 첫 건), 위험 명령은 앞에 "위험한 명령 · "
 * @param pending - 대기 중인 승인 (호출 순서)
 */
export const approvalNotice = (
  pending: readonly Pick<ChatApproval, "title" | "tool" | "risk">[],
  root: string,
): { readonly title: string; readonly body: string } | null => {
  const [first] = pending;
  return first
    ? {
        title: `${pending.length > 1 ? `승인 대기 ${pending.length}건` : "승인 필요"} · ${projectNameOf(root)}`,
        body: `${first.risk === "R3" ? "위험한 명령 · " : ""}${approvalBody(first, root)}`,
      }
    : null;
};

// 새로 생긴 대기 승인·질문
export const newPending = <T extends { readonly requestId: string; readonly status: string }>(
  before: readonly T[],
  after: readonly T[],
): readonly T[] => {
  const known = new Set(before.map((approval) => approval.requestId));
  return after.filter((approval) => approval.status === "pending" && !known.has(approval.requestId));
};

// 질문 알림 본문: 첫 질문 (여러 개면 개수)
export const questionBody = (question: Pick<ChatQuestion, "questions">): string => {
  const first = question.questions[0]?.question ?? "질문";
  return question.questions.length > 1 ? `${first} 외 ${question.questions.length - 1}개` : first;
};

// 턴 끝 알림 (창이 비활성일 때만 Main이 띄움): 직접 중단한 경우는 사용자가 보고 있으므로 없음
export const completionNotice = (
  ending: TurnEnding,
  resultText: string | null,
): { readonly title: string; readonly body: string } | null => {
  const firstLine =
    (resultText ?? "")
      .split("\n")
      .find((line) => line.trim() !== "")
      ?.trim() ?? "";
  const body = firstLine.length > 80 ? `${firstLine.slice(0, 79)}…` : firstLine || "다음 지시를 기다립니다.";
  return ending === "completed"
    ? { title: "Claude가 응답을 마쳤습니다", body }
    : ending === "error"
      ? { title: "Claude가 오류로 멈췄습니다", body: "앱에서 오류 내용을 확인하세요." }
      : ending === "maxTurns"
        ? { title: "Claude가 최대 턴 수에 도달해 멈췄습니다", body: "이어서 하려면 다음 지시를 보내세요." }
        : null;
};

const pendingCount = (items: readonly { readonly status: string }[]): number =>
  items.filter((item) => item.status === "pending").length;

/**
 * 시스템 알림·Dock 배지 연결 (M5-03, PM-03): 새 승인·질문 대기 → 알림(창 비활성일 때만, Main 판단), 대기 수 → 배지
 */
export const useNotifications = (root: string): void => {
  // 대화 탭마다: 알림 출처·배지·클릭이 그 탭 (작업 공간 이름은 Main이 탭 id에서 찾음)
  const scope = useChatScope();
  const chatApi = useChatStore.useApi();
  const composerFocusApi = useComposerFocus.useApi();
  useEffect(() => {
    const bridged = hasAdeBridge();
    const workspaceId = scope.id;
    const offStore = bridged
      ? chatApi.subscribe((state, previous) => {
          const added = state.approvals === previous.approvals ? [] : newPending(previous.approvals, state.approvals);
          // 한 번에 여러 건이 생겨도 알림은 하나 (같은 창의 이전 승인 알림은 Main이 닫고 바꿈)
          const notice =
            added.length > 0
              ? approvalNotice(
                  state.approvals.filter((approval) => approval.status === "pending"),
                  root,
                )
              : null;
          notice && void window.ade.invoke("notify.send", { kind: "approval", ...notice, workspaceId });
          const asked = state.questions === previous.questions ? [] : newPending(previous.questions, state.questions);
          asked.forEach(
            (question) =>
              void window.ade.invoke("notify.send", {
                kind: "approval",
                title: "Claude가 질문했습니다",
                body: questionBody(question),
                workspaceId,
              }),
          );
          // 턴이 끝남 (실행 중 → 끝): 다른 앱에서 일하다 돌아올 때를 알림
          const ended = previous.running && !state.running ? state.turns.at(-1)?.end : undefined;
          const done = ended ? completionNotice(ended.ending, ended.resultText) : null;
          done && void window.ade.invoke("notify.send", { kind: "done", ...done, workspaceId });
          // 배지: 지금 답해야 하는 승인·질문 수
          const count = pendingCount(state.approvals) + pendingCount(state.questions);
          const before = pendingCount(previous.approvals) + pendingCount(previous.questions);
          count !== before && void window.ade.invoke("notify.badge", { count, workspaceId });
        })
      : undefined;
    const offMain = bridged
      ? onScopeEvent(scope, (event) => {
          // 이 작업 공간이 띄운 알림만
          const clicked = event.type === "notify.clicked" && event.workspaceId === workspaceId ? event.kind : null;
          // 이 대화 탭을 보이게 한 뒤 승인 카드로
          clicked && activateChatTab(scope, scope.id);
          clicked === "approval" && requestAnimationFrame(focusPendingDecision);
          // 완료 알림을 누르면 바로 다음 지시를 쓰게 입력창으로
          clicked === "done" && composerFocusApi.setState({ pending: true });
        })
      : undefined;
    return () => {
      offStore?.();
      offMain?.();
    };
  }, [root, scope, chatApi, composerFocusApi]);
};

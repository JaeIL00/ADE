import { PLAN_ATTACH_TITLE, type StepId, attachChat, briefOf, detachRef, isOpenPlan } from "#shared/domain/plan.mts";
import type { ChatCommands } from "../../stores/chat-actions.mts";
import { readPlan, updatePlan } from "../../stores/plans.mts";
import type { WorkspaceScope } from "../../stores/scope.mts";
import { activateChatTab, openConnectedChat } from "../chat-tabs/chat-tabs.mts";
import { briefKindOf, withBrief } from "./plan-view.mts";

/**
 * 계획표의 [이 단계로 새 채팅]: 새 탭을 열어 단계에 붙이고 그 탭으로 (맥락은 첫 메시지 때 usePlanStart가 붙임)
 * @param kind - 맥락 종류 (리뷰 채팅은 목표·확정 사항만)
 * @returns 한도 안에 연결되지 않으면 null
 */
export const openPlanChat = async (
  scope: WorkspaceScope,
  key: string,
  step: StepId,
  kind: "step" | "review",
): Promise<{ readonly id: string; readonly commands: ChatCommands } | null> => {
  const opened = await openConnectedChat(scope);
  // 미리 적어 둔 맥락 (보낸 때는 첫 메시지에서 새로 만들어 기록)
  opened &&
    updatePlan(key, (plan) =>
      isOpenPlan(plan)
        ? withBrief(attachChat(plan, opened.id, step), opened.id, briefOf(plan, step, kind), null)
        : null,
    );
  opened && activateChatTab(scope, opened.id);
  return opened;
};

/**
 * 이미 시작한 채팅을 단계에 붙임: 맥락을 다음 메시지로 한 번 보냄 (보낸 글이 대화에 보이므로 맥락 블록은 없음)
 */
export const attachStartedChat = async (
  key: string,
  here: { readonly tab: string; readonly session: string | null },
  step: StepId,
  send: (text: string) => Promise<void>,
): Promise<void> => {
  const plan = readPlan(key);
  const brief = isOpenPlan(plan) ? briefOf(plan, step, briefKindOf(step)) : null;
  // 옛 링크(세션으로 찾은 다른 탭 것 포함)를 떼고 이 탭에 하나만
  brief &&
    updatePlan(
      key,
      (current) =>
        current && withBrief(attachChat(detachRef(current, here), here.tab, step), here.tab, null, Date.now()),
    );
  brief && (await send(`${PLAN_ATTACH_TITLE}\n\n${brief}`));
};

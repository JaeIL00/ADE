import { useEffect, useRef } from "react";
import { briefOf, chatStepOf, isOpenPlan, linkSession, suggest } from "#shared/domain/plan.mts";
import { usePlanStart } from "../../stores/chat-actions.mts";
import { useChatStore } from "../../stores/chat.mts";
import { planKeyOf, readPlan, updatePlan, usePlan } from "../../stores/plans.mts";
import { useChatScope } from "../../stores/scope.mts";
import { turnText } from "../chat/turn-text.mts";
import { briefKindOf, stepSuggestionOf, suggestionTurnOf, withBrief } from "./plan-view.mts";

/**
 * 단계에 붙은 대화 기록 (화면 없음, 목업 24-06·24-08): 대화 탭마다 하나
 * 새 대화의 첫 메시지에 작업 맥락 · 세션 id 잇기 · 끝난 턴의 ade-step 블록을 Claude 제안으로 (계획 밖 대화는 읽지 않음)
 */
export const PlanStepRecorder: React.FC<{ readonly root: string; readonly branch: string | null }> = ({
  root,
  branch,
}) => {
  const tab = useChatScope().id;
  const key = branch ? planKeyOf(root, branch) : null;
  const startApi = usePlanStart.useApi();
  const chatApi = useChatStore.useApi();
  const session = useChatStore((state) => state.session?.id ?? state.resumed?.sessionId ?? null);
  const plan = usePlan(key);
  // 붙었지만 아직 세션을 모르는 링크 (새로 시작했거나 시작한 채팅을 붙였을 때)
  const unlinked = plan?.chats.some((c) => c.tab === tab && c.session === null) ?? false;

  // 첫 메시지 때 읽음 (최신 계획으로): 보낸 맥락은 링크에 남겨 첫 메시지 위 블록으로
  useEffect(() => {
    startApi.setState({
      prepare: () => {
        const current = key ? readPlan(key) : null;
        const step = isOpenPlan(current) ? chatStepOf(current, { tab, session: null }) : null;
        const brief = current && step ? briefOf(current, step, briefKindOf(step)) : null;
        key && brief && updatePlan(key, (next) => next && withBrief(next, tab, brief, Date.now()));
        return brief;
      },
    });
    return () => startApi.setState({ prepare: null });
  }, [startApi, key, tab]);

  // 탭이 닫혀도 세션 id로 단계를 찾게 (이미 이은 링크는 같은 탭에서 연 다른 대화로 옮기지 않음)
  useEffect(() => {
    key && session && unlinked && updatePlan(key, (current) => current && linkSession(current, tab, session));
  }, [key, session, unlinked, tab]);

  // 마지막 턴이 끝나면 한 번 (원시값만 골라 스트리밍마다 다시 돌지 않게)
  const ended = useChatStore((state) => {
    const turn = state.turns.at(-1);
    return turn?.end ? turn.id : null;
  });
  // 읽은 턴 (처음 마운트할 때 있던 턴은 지난 기록이라 읽지 않음)
  const seen = useRef<ReadonlySet<string> | null>(null);
  useEffect(() => {
    const state = chatApi.getState();
    const known = seen.current ?? new Set(state.turns.map((turn) => turn.id));
    const turn = suggestionTurnOf(state.turns, state.resumed?.turnCount ?? 0, known);
    seen.current = turn ? new Set([...known, turn.id]) : known;
    const current = key ? readPlan(key) : null;
    const ref = { tab, session: state.session?.id ?? state.resumed?.sessionId ?? null };
    const step = isOpenPlan(current) ? chatStepOf(current, ref) : null;
    const suggestion = turn && step ? stepSuggestionOf(tab, step, turnText(turn)) : null;
    key && suggestion && updatePlan(key, (next) => next && suggest(next, suggestion));
  }, [ended, chatApi, key, tab]);

  return null;
};

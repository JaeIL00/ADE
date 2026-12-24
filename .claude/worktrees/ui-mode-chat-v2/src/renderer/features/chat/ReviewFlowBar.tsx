import { useEffect } from "react";
import { completeReview, recordFix, recordVerify } from "#shared/domain/review-record.mts";
import {
  buildFixRequest,
  buildVerifyRequest,
  isVerifyRequest,
  reviewPrOf,
  reviewStageOf,
} from "#shared/domain/review-request.mts";
import { Button } from "../../components/ui/Button.tsx";
import { useChatStore } from "../../stores/chat.mts";
import { useReviewPrefs } from "../../stores/review-prefs.mts";
import { reviewRecordKeyOf, useReviewRecord, useReviewRecords } from "../../stores/review-records.mts";
import { Icon } from "../../theme/icons.tsx";
import type { SkillEntry } from "#shared/domain/skill.mts";
import { type ReviewFlowAction, type SkillLink, reviewFlowPrefixOf, reviewFlowViewOf } from "./review-flow.mts";
import { turnText } from "./turn-text.mts";

const requestOf = (action: ReviewFlowAction): string =>
  action.request === "verify" ? buildVerifyRequest() : buildFixRequest();

/**
 * 다음 행동으로 권하는 스킬 버튼: 설치된 스킬만, 누르면 /이름을 같은 대화로
 */
export const SkillLinkButtons: React.FC<{
  readonly links: readonly SkillLink[];
  readonly installed: readonly SkillEntry[];
  readonly onSend: (text: string) => void;
}> = ({ links, installed, onSend }) =>
  links
    .filter((link) => installed.some((entry) => entry.name === link.name))
    .map((link) => (
      <Button key={link.name} size="sm" variant="plain" title={`/${link.name}`} onClick={() => onSend(`/${link.name}`)}>
        {link.label}
      </Button>
    ));

type ReviewFlowBarProps = {
  // 작업 공간 폴더 (리뷰 기록 키)
  readonly root: string;
  // 같은 대화로 보내기 (입력창과 같은 길)
  readonly onSend: (text: string) => void;
  // 설치된 스킬 (다음 행동 스킬 버튼)
  readonly installed: readonly SkillEntry[];
};

/**
 * PR 코드 리뷰 대화의 다음 단계 (리뷰 → 확인 → 수정, CR-05): 리뷰 요청으로 시작한 대화에서만, 턴이 다 끝났을 때 입력창 위에
 * 단계가 바뀌면 PR의 리뷰 기록(CR-04)도 갱신
 */
export const ReviewFlowBar: React.FC<ReviewFlowBarProps> = ({ root, onSend, installed }) => {
  const skills = useReviewPrefs((state) => state.skills);
  // 일부만 불러온 지난 대화도 첫 프롬프트는 history에 있음
  const firstPrompt = useChatStore(
    (state) => state.history?.firstPrompt ?? state.turns.find((turn) => turn.userText !== null)?.userText ?? null,
  );
  // 문자열 하나로 골라 턴 스트리밍마다 다시 그리지 않게
  const stage = useChatStore((state) =>
    reviewStageOf(
      firstPrompt,
      state.turns.map((turn) => turn.userText),
      skills,
    ),
  );
  // 응답 중·대기 메시지(두 번째 리뷰 스킬)·승인 대기가 남았으면 아직 다음 단계가 아님
  const idle = useChatStore(
    (state) =>
      !state.running &&
      state.queued.length === 0 &&
      state.turns.at(-1)?.end != null &&
      state.approvals.every((approval) => approval.status !== "pending"),
  );
  const sessionId = useChatStore((state) => state.session?.id ?? state.resumed?.sessionId ?? null);
  // 이 앱 실행에서 시작한 대화 (다시 연 지난 대화는 회차로 세지 않음)
  const live = useChatStore((state) => state.resumed === null);
  const lastEnding = useChatStore((state) => state.turns.at(-1)?.end?.ending ?? null);
  // 마지막 확인 요청의 응답 본문 (뒤에 질문을 더해도 확인 결과는 이 턴)
  const verifyText = useChatStore((state) => {
    const turn = state.turns.findLast((candidate) => isVerifyRequest(candidate.userText));
    return turn?.end ? turnText(turn) : null;
  });
  const pr = reviewPrOf(firstPrompt, skills);
  const recordKey = pr === null ? null : reviewRecordKeyOf(root, pr);
  const record = useReviewRecord(recordKey);
  // 이 대화가 그 PR의 마지막 리뷰일 때만 회차를 보임
  const round = record && record.session !== null && record.session === sessionId ? record.rounds : null;

  useEffect(() => {
    const update = useReviewRecords.getState().update;
    recordKey &&
      sessionId &&
      idle &&
      stage === "reviewed" &&
      live &&
      lastEnding === "completed" &&
      update(recordKey, (current) => current && completeReview(current, sessionId));
    recordKey &&
      sessionId &&
      idle &&
      stage === "verified" &&
      verifyText !== null &&
      update(recordKey, (current) => current && recordVerify(current, sessionId, verifyText));
    // 수정은 보낸 순간 (끝나기 전에 앱을 닫아도 "수정 뒤 다시 리뷰 필요")
    recordKey &&
      sessionId &&
      stage === "fixed" &&
      update(recordKey, (current) => current && recordFix(current, sessionId));
  }, [recordKey, sessionId, idle, stage, live, lastEnding, verifyText]);

  const view = idle ? reviewFlowViewOf(stage, round, verifyText) : null;
  const prefix = reviewFlowPrefixOf(pr, round);
  return view ? (
    <div
      data-component="ReviewFlowBar"
      data-stage={stage}
      data-warning={view.warning || undefined}
      role="group"
      aria-label="코드 리뷰 다음 단계"
      className={`flex flex-col gap-1 rounded-lg px-4 py-2 text-callout text-fg-secondary ${
        view.warning ? "bg-warning-subtle" : "bg-surface-sunken"
      }`}
    >
      <div className="flex items-center gap-2">
        <Icon
          concept={view.warning ? "warning" : "pullRequest"}
          size={12}
          className={`shrink-0 ${view.warning ? "text-warning" : ""}`}
        />
        <span className="min-w-0 flex-1 truncate">
          {prefix && <span className="text-fg numeric">{prefix} · </span>}
          {view.label}
        </span>
        {view.secondary && (
          <Button size="sm" variant="plain" onClick={() => view.secondary && onSend(requestOf(view.secondary))}>
            {view.secondary.label}
          </Button>
        )}
        {view.primary && (
          <Button size="sm" variant="primary" onClick={() => view.primary && onSend(requestOf(view.primary))}>
            {view.primary.label}
          </Button>
        )}
      </div>
      {view.hint && <p className="pl-5 text-caption text-fg-tertiary">{view.hint}</p>}
      {view.skills.length > 0 && (
        <div className="flex flex-wrap gap-1 pl-4">
          <SkillLinkButtons links={view.skills} installed={installed} onSend={onSend} />
        </div>
      )}
    </div>
  ) : null;
};

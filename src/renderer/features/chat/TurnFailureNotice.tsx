import type { TurnFailure } from "#shared/domain/agent.mts";
import { Button } from "../../components/ui/Button.tsx";
import { Icon } from "../../theme/icons.tsx";
import { useTurnActions } from "./turn-actions.mts";

// 실패 종류 → 제목(무엇이) + 원인·다음 행동 (DS 13 문구: 원인 + 다음 행동, 사과 없음)
const COPY: Readonly<Record<TurnFailure, { readonly title: string; readonly body: string }>> = {
  auth: {
    title: "Claude Code 로그인이 만료되었습니다",
    body: "터미널에서 claude를 실행해 /login으로 다시 로그인한 뒤 메시지를 다시 보내세요.",
  },
  billing: {
    title: "결제 문제로 요청이 거부되었습니다",
    body: "Claude 계정의 결제·구독 상태를 확인한 뒤 메시지를 다시 보내세요.",
  },
  overloaded: {
    title: "Anthropic API에 일시적인 문제가 있습니다",
    body: "잠시 뒤 메시지를 다시 보내세요.",
  },
  model: {
    title: "이 모델을 쓸 수 없습니다",
    body: "입력창의 모델 메뉴에서 다른 모델을 고른 뒤 메시지를 다시 보내세요.",
  },
};

/**
 * 할 일이 정해진 API 실패 안내 (목업 05 "안내 / 인증 오류"): 제목 굵게 · 원인과 다음 행동 · 행동 버튼
 * CLI 영어 안내("Not logged in · Please run /login") 대신
 */
export const TurnFailureNotice: React.FC<{ readonly failure: TurnFailure }> = ({ failure }) => {
  const actions = useTurnActions();
  const copy = COPY[failure];
  return (
    <div
      data-component="TurnFailureNotice"
      data-failure={failure}
      role="alert"
      // 요청이 거부돼 턴이 끝남 = 실패 (목업 05 "안내 / 인증 오류" danger + octagon-alert) — 재시도 중(진행)은 warning
      className="flex items-start gap-2 rounded-lg bg-danger-subtle px-inset-card py-2 text-callout text-fg"
    >
      <Icon concept="blocked" size={16} className="mt-px shrink-0 text-danger" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="font-semibold">{copy.title}</p>
        <p className="text-fg-secondary">{copy.body}</p>
        {failure === "auth" && actions?.openLoginTerminal && (
          <div>
            <Button size="sm" variant="secondary" onClick={actions.openLoginTerminal}>
              터미널에서 로그인
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};

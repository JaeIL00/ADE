import type { TurnEnding } from "#shared/domain/agent.mts";

// 고정 헤더 계산 입력 (스크롤 내용 좌표, px)
export type StickyInput = {
  // 상단 줄의 프롬프트를 가진 턴 (없으면 null)
  readonly owner: number | null;
  // 그 턴 말풍선의 아래쪽. 말풍선이 상단 턴 밖(더 위)에 있으면 null
  readonly promptBottom: number | null;
  readonly scrollTop: number;
};

// 프롬프트가 있는 턴만 헤더 대상 (첨부만 보낸 턴은 텍스트가 빈 문자열)
type PromptTurn = { readonly userText: string | null };

const hasPrompt = (turn: PromptTurn): boolean => turn.userText !== null;

/**
 * 상단 턴의 프롬프트 주인: 자기 자신 또는 앞쪽으로 가장 가까운 프롬프트 턴
 * @returns 없으면 null
 */
export const promptOwnerOf = (turns: readonly PromptTurn[], index: number): number | null => {
  const owner = turns.findLastIndex((turn, at) => at <= index && hasPrompt(turn));
  return owner < 0 ? null : owner;
};

/**
 * 고정 헤더에 둘 턴: 원래 말풍선이 상단에 조금이라도 보이면 숨김
 * 상단에 붙은 띠라 다음 프롬프트가 와도 밀어내지 않고 바로 바뀜
 * @returns 숨기면 null
 */
export const stickyPromptAt = ({ owner, promptBottom, scrollTop }: StickyInput): number | null =>
  owner === null || (promptBottom !== null && promptBottom > scrollTop) ? null : owner;

// 고정 헤더 상태 칸: 응답 중 · 끝남(변경 파일 수) · 중단 · 오류 (끝 정보가 없는 지난 턴은 표시 없음)
export type PromptStatus =
  | { readonly kind: "running" }
  | { readonly kind: "done"; readonly changed: number }
  | { readonly kind: "interrupted" }
  | { readonly kind: "error" };

type StatusTurn = {
  readonly end: { readonly ending: TurnEnding; readonly touchedPaths: readonly unknown[] } | null;
};

/**
 * 프롬프트 턴의 상태
 * @param running - 이 턴이 지금 응답 중인지 (마지막 턴 + 실행 중)
 */
export const promptStatusOf = (turn: StatusTurn, running: boolean): PromptStatus | null =>
  running
    ? { kind: "running" }
    : !turn.end
      ? null
      : turn.end.ending === "interrupted"
        ? { kind: "interrupted" }
        : turn.end.ending === "error"
          ? { kind: "error" }
          : { kind: "done", changed: turn.end.touchedPaths.length };

// 상태 문구 ("완료 · 파일 3개 변경")
export const promptStatusLabel = (status: PromptStatus): string =>
  status.kind === "running"
    ? "응답 중"
    : status.kind === "interrupted"
      ? "중단됨"
      : status.kind === "error"
        ? "오류"
        : status.changed > 0
          ? `완료 · 파일 ${status.changed}개 변경`
          : "완료";

import type { TurnEnding } from "#shared/domain/agent.mts";

// 턴 끝 → 화면 읽기 프로그램 안내 (오류는 role="alert"가 따로 읽음)
const ANNOUNCEMENT: Readonly<Record<TurnEnding, string>> = {
  completed: "Claude 응답 완료",
  interrupted: "중단됨",
  maxTurns: "최대 턴 수에 도달해 멈춤",
  error: "",
};

/**
 * 실행 상태 안내 문구: 실행 중엔 비움(다음 끝을 다시 읽도록), 끝나면 끝난 방식
 * @param ending - 마지막 턴의 끝 (없으면 null)
 */
export const runAnnouncementOf = (running: boolean, ending: TurnEnding | null): string =>
  running || ending === null ? "" : ANNOUNCEMENT[ending];

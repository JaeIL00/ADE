import type { ProjectPath } from "#shared/domain/brand.mts";
import type { ChatTurn } from "../../stores/chat.mts";

// 되감기로 잃는 것과 남는 것 (목업 14-06 "영향 요약"): 사라질 사용자 메시지 수 · 그 사이 바뀌어 그대로 남는 파일
export type RewindImpact = { readonly messages: number; readonly paths: readonly ProjectPath[] };

// 시트에 이름을 보이는 파일 수 (넘으면 "외 N개")
export const REWIND_PATHS_SHOWN = 5;

/**
 * @param targetId - 되감을 턴 (이 턴부터 끝까지 사라짐)
 * @returns 대상 턴이 없으면 null
 */
export const rewindImpactOf = (turns: readonly ChatTurn[], targetId: string | null): RewindImpact | null => {
  const index = turns.findIndex((turn) => turn.id === targetId);
  const after = index < 0 ? [] : turns.slice(index);
  return index < 0
    ? null
    : {
        messages: after.filter((turn) => turn.origin === "user").length,
        paths: [...new Set(after.flatMap((turn) => turn.end?.touchedPaths ?? []))],
      };
};

/**
 * 영향 문장 — 되돌릴 수 없는 쪽(대화)과 되돌려지지 않는 쪽(파일)을 나눠 말함
 * @returns 대화 · 파일 두 문장
 */
export const rewindImpactText = (impact: RewindImpact): { readonly chat: string; readonly files: string } => ({
  chat: `메시지 ${impact.messages}개와 그 응답이 대화에서 사라집니다.`,
  files:
    impact.paths.length === 0
      ? "이 사이에 바뀐 파일은 없습니다."
      : `이 사이에 바뀐 파일 ${impact.paths.length}개는 그대로 남습니다.`,
});

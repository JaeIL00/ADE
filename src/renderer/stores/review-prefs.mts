import { useRepoSettings } from "./repo-settings.mts";

export type ReviewPrefs = { readonly skills: readonly string[] };

/**
 * 설정 › 저장소 › Git · 리뷰: 리뷰 요청·리뷰 대화 판정에 쓸 스킬 목록 (저장소 설정)
 */
export const useReviewPrefs = <T,>(select: (prefs: ReviewPrefs) => T): T =>
  useRepoSettings((state) => select({ skills: state.settings.reviewSkills }));

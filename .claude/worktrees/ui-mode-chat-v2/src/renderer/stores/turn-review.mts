import { createScoped } from "./scope.mts";
import type { ProjectPath } from "#shared/domain/brand.mts";

// 턴 변경 파일 차례로 검토 (목업 14-04): 요약 카드에서 고른 파일과 그 턴의 파일 목록 — 검토 패널에서 "2 / 3"으로 이어 봄
export type TurnReview = {
  readonly turnId: string;
  readonly paths: readonly ProjectPath[];
  readonly index: number;
  // 그 파일을 검토 패널에 여는 동작 (요약 카드와 같은 길: 바뀐 파일은 diff, 새 파일은 파일)
  readonly open: (path: ProjectPath) => void;
};

export const useTurnReview = createScoped<{ readonly review: TurnReview | null }>(() => ({ review: null }));

// 다음·이전 순번 (끝에서 멈춤 — 처음으로 돌아가면 다 본 줄 모름)
export const steppedIndex = (index: number, step: 1 | -1, count: number): number | null => {
  const next = index + step;
  return next >= 0 && next < count ? next : null;
};

// 요약 카드에서 파일을 고름: 그 파일부터 검토 시작
export const startTurnReview = (review: TurnReview): void => {
  useTurnReview.setState({ review });
  const path = review.paths[review.index];
  path && review.open(path);
};

/**
 * 다음·이전 파일로
 * @returns 옮긴 파일 (끝이면 null)
 */
export const stepTurnReview = (step: 1 | -1): ProjectPath | null => {
  const review = useTurnReview.getState().review;
  const index = review ? steppedIndex(review.index, step, review.paths.length) : null;
  const path = review && index !== null ? (review.paths[index] ?? null) : null;
  review && index !== null && useTurnReview.setState({ review: { ...review, index } });
  review && path && review.open(path);
  return path;
};

export const endTurnReview = (): void => useTurnReview.setState({ review: null });

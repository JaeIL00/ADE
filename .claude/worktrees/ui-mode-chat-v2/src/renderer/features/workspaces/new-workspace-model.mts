import { freeFallbackSlug, isValidBranchName, slugOf } from "#shared/domain/workspace-slug.mts";

// 새 작업 공간 시트 계산 (설계 6.1, 순수 함수)

/**
 * 설명 → 이름(slug): 영문이면 바로, 아니면 생성된 이름(Haiku) → 시각 이름 (이미 있으면 -2, -3…)
 * @param generated - 한글 설명으로 만든 영어 이름 (없으면 null)
 * @param taken - 접두어 아래 이미 있는 이름들
 */
export const nameFromPrompt = (
  prompt: string,
  generated: string | null,
  now: Date,
  taken: ReadonlySet<string> = new Set(),
): string => slugOf(prompt) ?? generated ?? freeFallbackSlug(now, taken);

// 한글 등 영문 단어가 없는 설명인지 (Haiku로 이름을 만들지)
export const needsGeneratedName = (prompt: string): boolean => prompt.trim() !== "" && slugOf(prompt) === null;

// 접두어 + 이름 → 브랜치
export const branchOf = (prefix: string, name: string): string => `${prefix}${name}`;

// 브랜치 → 작업 공간 이름 (마지막 조각)
export const nameOfBranch = (branch: string): string => branch.split("/").filter(Boolean).at(-1) ?? branch;

export type BranchCheck = { readonly exists: boolean; readonly usedBy: string | null; readonly valid: boolean };

// 확인한 브랜치와 그 결과 (확인 실패면 check null)
export type CheckedBranch = { readonly branch: string; readonly check: BranchCheck | null };

// 지금 브랜치의 확인이 아직 안 끝났는지 (이전 브랜치 결과로 만들기를 허용하지 않게)
export const isChecking = (branch: string, checked: CheckedBranch | null): boolean => checked?.branch !== branch;

// 지금 브랜치의 확인 결과 (다른 브랜치 결과는 버림)
export const checkFor = (branch: string, checked: CheckedBranch | null): BranchCheck | null =>
  checked?.branch === branch ? checked.check : null;

export type SheetProblem =
  | { readonly kind: "noCommits" }
  | { readonly kind: "invalid" }
  | { readonly kind: "inUse"; readonly usedBy: string }
  | { readonly kind: "existing" }
  | null;

/**
 * 시트 안내·막힘 (E2·E3): 커밋 없음 > 잘못된 이름 > 다른 작업 공간이 씀 > 있는 브랜치(안내만)
 */
export const sheetProblemOf = (hasCommits: boolean, branch: string, check: BranchCheck | null): SheetProblem =>
  !hasCommits
    ? { kind: "noCommits" }
    : !isValidBranchName(branch)
      ? { kind: "invalid" }
      : check?.usedBy
        ? { kind: "inUse", usedBy: check.usedBy }
        : check?.exists
          ? { kind: "existing" }
          : null;

// 만들 수 있는지 (있는 브랜치는 그 브랜치로 만듦)
export const canCreate = (problem: SheetProblem): boolean => problem === null || problem.kind === "existing";

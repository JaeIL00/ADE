import type { GitMarkBy } from "#shared/domain/git-marks.mts";
import type { GitBranch } from "#shared/domain/git.mts";
import type { PullRequestInfo } from "#shared/domain/pr.mts";

// Git 상태 변화에서 표식 감지 (설계 4.9): 누가 했든 같은 표식이 남게 앱 동작이 아닌 상태 변화로 판정

// 앱 푸시 직후로 보는 시간 (상태 갱신이 늦게 와도 "나"로)
export const APP_PUSH_WINDOW_MS = 15_000;

export type BranchSnapshot = Pick<GitBranch, "head" | "upstream" | "ahead" | "detached">;

export type PushDetected = { readonly target: string; readonly commits: number };

/**
 * 푸시 감지: 같은 브랜치에서 안 올린 커밋이 0이 됨, 또는 upstream이 새로 생김(게시)
 * @returns 푸시가 아니면 null
 */
export const detectPush = (previous: BranchSnapshot | null, next: BranchSnapshot): PushDetected | null =>
  previous === null || previous.detached || next.detached || previous.head !== next.head || !next.upstream
    ? null
    : previous.upstream === next.upstream && previous.ahead > 0 && next.ahead === 0
      ? { target: next.upstream, commits: previous.ahead }
      : previous.upstream === undefined
        ? { target: next.upstream, commits: 0 }
        : null;

/**
 * 푸시를 누가 했나
 * @param appPushAt - 앱 Git 패널 푸시 시각 (없으면 null)
 */
export const pushMarkBy = (appPushAt: number | null, now: number, turnRunning: boolean): GitMarkBy =>
  appPushAt !== null && now - appPushAt <= APP_PUSH_WINDOW_MS ? "me" : turnRunning ? "claude" : "terminal";

export type PrSnapshot = { readonly head: string; readonly pr: Pick<PullRequestInfo, "number" | "state"> | null };

export type PrDetected = { readonly kind: "pr-open" | "pr-merged"; readonly number: number };

const live = (state: PullRequestInfo["state"]): boolean => state === "open" || state === "draft";

/**
 * PR 열림·병합 감지 (같은 브랜치에서 처음 본 값은 기준으로만 삼음)
 * @returns 바뀐 것이 없으면 null
 */
export const detectPr = (previous: PrSnapshot | null, next: PrSnapshot): PrDetected | null => {
  const before = previous && previous.head === next.head ? previous.pr : undefined;
  const now = next.pr;
  return before === undefined || now === null
    ? null
    : live(now.state) && (before === null || before.number !== now.number)
      ? { kind: "pr-open", number: now.number }
      : now.state === "merged" && before !== null && before.number === now.number && live(before.state)
        ? { kind: "pr-merged", number: now.number }
        : null;
};

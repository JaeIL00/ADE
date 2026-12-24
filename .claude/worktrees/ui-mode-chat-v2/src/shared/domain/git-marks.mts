import { z } from "zod";
import type { GitLogEntry } from "./git.mts";

// 대화 타임라인 Git 표식 (설계 4.9, 목업 17-16): 커밋·푸시·PR이 일어난 시점에 대화에 한 줄

export const GIT_MARK_KINDS = ["commit", "push", "pr-open", "pr-merged"] as const;
export type GitMarkKind = (typeof GIT_MARK_KINDS)[number];

// 누가 했나: Claude(턴 실행 중 HEAD 변화) · 나(앱 Git 패널) · 터미널(그 밖) · 원격(PR 병합 등 웹에서)
export const GIT_MARK_BY = ["claude", "me", "terminal", "remote"] as const;
export type GitMarkBy = (typeof GIT_MARK_BY)[number];

// 대화 하나에 남기는 표식 상한 (오래된 것부터 버림)
export const MAX_GIT_MARKS = 200;

export const GitMarkSchema = z.object({
  kind: z.enum(GIT_MARK_KINDS),
  // 커밋 해시 · 푸시 대상(origin/x) · PR 번호
  ref: z.string().min(1).max(200),
  // 커밋 제목 · PR 제목
  title: z.string().max(300),
  // 보조 정보: "파일 3" · "커밋 2" · "head → base"
  detail: z.string().max(200).nullable(),
  by: z.enum(GIT_MARK_BY),
  at: z.number(),
  // 몇 번째 턴 뒤에 그리나 (-1: 첫 턴 앞)
  afterTurn: z.number().int().min(-1),
});
export type GitMark = z.infer<typeof GitMarkSchema>;

// 같은 표식인지 (같은 커밋·같은 PR 상태는 한 번만)
const sameMark = (a: GitMark, b: GitMark): boolean =>
  a.kind === b.kind && a.ref === b.ref && (a.kind !== "push" || a.at === b.at);

/**
 * 표식 추가 (중복 제거, 시각 순, 상한 유지)
 * @returns 이미 있으면 원래 배열
 */
export const addGitMark = (marks: readonly GitMark[], mark: GitMark): readonly GitMark[] =>
  marks.some((existing) => sameMark(existing, mark))
    ? marks
    : [...marks, mark].toSorted((a, b) => a.at - b.at).slice(-MAX_GIT_MARKS);

/**
 * 커밋을 누가 했나
 * @param fromApp - 앱 Git 패널 커밋 콜백에서 온 해시
 * @param turnRunning - HEAD가 바뀔 때 Claude가 응답 중이었는지
 */
export const commitMarkBy = (fromApp: boolean, turnRunning: boolean): GitMarkBy =>
  fromApp ? "me" : turnRunning ? "claude" : "terminal";

/**
 * HEAD가 바뀐 뒤 새로 생긴 커밋 (오래된 것부터)
 * @param previousHead - 바뀌기 전 HEAD 해시 (모르면 null → 지금 HEAD 하나만)
 * @param log - HEAD부터의 최근 커밋
 * @returns 이전 HEAD가 목록에 없으면(리셋·브랜치 전환) 지금 HEAD 하나만
 */
export const newCommitsOf = (previousHead: string | null, log: readonly GitLogEntry[]): readonly GitLogEntry[] => {
  const index = previousHead === null ? -1 : log.findIndex((entry) => entry.hash === previousHead);
  return (index < 0 ? log.slice(0, 1) : log.slice(0, index)).toReversed();
};

// 특정 턴 뒤에 그릴 표식
export const marksAfterTurn = (marks: readonly GitMark[], turn: number): readonly GitMark[] =>
  marks.filter((mark) => mark.afterTurn === turn);

// 표식 본문 한 줄
export const gitMarkText = (mark: GitMark): string => {
  const detail = mark.detail ? ` · ${mark.detail}` : "";
  return mark.kind === "commit"
    ? `커밋 ${mark.ref.slice(0, 7)} · ${mark.title}${detail}`
    : mark.kind === "push"
      ? `푸시 → ${mark.ref}${detail}`
      : mark.kind === "pr-open"
        ? `PR #${mark.ref} 열림${detail}`
        : `PR #${mark.ref} 병합됨${detail}`;
};

// 표식 오른쪽 "누가"
export const gitMarkByLabel = (by: GitMarkBy): string =>
  by === "claude" ? "Claude" : by === "me" ? "나 · Git 패널" : by === "terminal" ? "터미널" : "원격";

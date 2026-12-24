import { z } from "zod";
import type { ProjectPath } from "./brand.mts";

const ProjectPathOut = z.string().transform((path) => path as ProjectPath);

export const GIT_CHANGES = [
  "unmodified",
  "modified",
  "added",
  "deleted",
  "renamed",
  "copied",
  "untracked",
  "ignored",
] as const;
export type GitChange = (typeof GIT_CHANGES)[number];

export const GitBranchSchema = z.object({
  head: z.string(),
  upstream: z.string().optional(),
  ahead: z.number(),
  behind: z.number(),
  detached: z.boolean(),
});
export type GitBranch = z.infer<typeof GitBranchSchema>;

export const GitFileStatusSchema = z.object({
  path: ProjectPathOut,
  origPath: ProjectPathOut.optional(),
  index: z.enum(GIT_CHANGES),
  worktree: z.enum(GIT_CHANGES),
  conflict: z.boolean(),
});
export type GitFileStatus = z.infer<typeof GitFileStatusSchema>;

export const GitStatusSchema = z.object({
  branch: GitBranchSchema,
  files: z.array(GitFileStatusSchema).readonly(),
  // 상한을 넘어 목록에서 뺀 파일 수 (.gitignore 없는 생성 폴더 등, 없으면 생략)
  omitted: z.number().int().positive().optional(),
  // 원격 저장소가 하나도 없음 (게시·푸시할 곳이 없어 그 동작을 보이지 않음, 있으면 생략)
  noRemote: z.literal(true).optional(),
});
export type GitStatus = z.infer<typeof GitStatusSchema>;

// diff hunk 한 줄 (GT-13 거터 표시·인라인 펼침)
export const DiffLineSchema = z.object({ type: z.enum(["add", "del", "ctx"]), text: z.string() });
export type DiffLine = z.infer<typeof DiffLineSchema>;

// unified diff hunk: 줄 번호는 1부터, 줄 수 0이면 해당 쪽에 줄 없음
export const HunkSchema = z.object({
  oldStart: z.number(),
  oldLines: z.number(),
  newStart: z.number(),
  newLines: z.number(),
  lines: z.array(DiffLineSchema).readonly(),
});
export type Hunk = z.infer<typeof HunkSchema>;

// 최근 커밋 한 줄 (git.log, GT-10). time은 초 단위 커밋 시각
export type GitLogEntry = {
  readonly hash: string;
  readonly shortHash: string;
  readonly subject: string;
  readonly author: string;
  readonly time: number;
};

// Git 패널 최근 커밋 개수 (목업 08 "최근 커밋 (10)")
export const RECENT_COMMITS = 10;
// 최근 커밋 상한 (git.log 계약과 같음) — 그 이상은 터미널의 git log
export const MAX_RECENT_COMMITS = 100;

// "더 보기" (목업 08-16): 10개씩 더, 상한까지
export const nextCommitCount = (count: number): number => Math.min(count + RECENT_COMMITS, MAX_RECENT_COMMITS);

// 더 볼 커밋이 있을 수 있는지: 요청한 만큼 다 왔고 상한 전이면
export const hasMoreCommits = (loaded: number, count: number): boolean =>
  loaded >= count && count < MAX_RECENT_COMMITS;

// 브랜치 목록 (GT-09 브랜치 메뉴): 로컬은 현재·upstream·앞섬·마지막 커밋 시각, 원격은 "origin/main" 꼴 이름
export const GitBranchesSchema = z.object({
  local: z
    .array(
      z.object({
        name: z.string(),
        current: z.boolean(),
        upstream: z.string().nullable(),
        ahead: z.number(),
        time: z.number(),
      }),
    )
    .readonly(),
  remote: z.array(z.object({ name: z.string(), time: z.number() })).readonly(),
});
export type GitBranches = z.infer<typeof GitBranchesSchema>;

// 커밋 참조: 해시(7~40자), 부모는 끝에 ^ (git 인자로 넘기기 전 검증, 옵션 주입 방지)
export const CommitRefSchema = z.string().regex(/^[0-9a-f]{7,40}\^?$/);

// 커밋의 변경 파일 한 줄 (name-status)
export const CommitFileSchema = z.object({
  path: ProjectPathOut,
  change: z.enum(["added", "modified", "deleted", "renamed"]),
});
export type CommitFile = z.infer<typeof CommitFileSchema>;

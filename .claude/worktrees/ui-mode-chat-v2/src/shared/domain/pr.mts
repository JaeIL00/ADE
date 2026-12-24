import { z } from "zod";

export const GitHostKindSchema = z.enum(["github", "gitea"]);
export type GitHostKind = z.infer<typeof GitHostKindSchema>;

// 원격 URL에서 읽은 저장소 위치 (kind null = 지원하지 않는 호스트)
export const GitHostSchema = z.object({
  kind: GitHostKindSchema.nullable(),
  hostname: z.string(),
  owner: z.string(),
  repo: z.string(),
});
export type GitHost = z.infer<typeof GitHostSchema>;

export const PullRequestInfoSchema = z.object({
  number: z.number(),
  title: z.string(),
  state: z.enum(["open", "draft", "merged", "closed"]),
  url: z.string(),
  // 체크 요약 (없으면 null)
  checks: z
    .object({
      passed: z.number(),
      failed: z.number(),
      pending: z.number(),
      // 실패한 체크 이름 (목업 16-06 "실패한 job 이름 한 줄")
      failedNames: z.array(z.string()).readonly().optional(),
    })
    .nullable(),
  review: z.enum(["approved", "changesRequested", "required"]).nullable(),
});
export type PullRequestInfo = z.infer<typeof PullRequestInfoSchema>;

export const PrCliSchema = z.enum(["gh", "tea"]);
export type PrCli = z.infer<typeof PrCliSchema>;

// PR 조회 결과 (PR-02·06): 인증·CLI 문제는 오류가 아닌 안내 상태
export const PrLookupSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("found"), host: GitHostSchema, pr: PullRequestInfoSchema }),
  z.object({ status: z.literal("none"), host: GitHostSchema }),
  z.object({ status: z.literal("cliMissing"), host: GitHostSchema, cli: PrCliSchema, giteaMcp: z.boolean() }),
  z.object({ status: z.literal("unauthenticated"), host: GitHostSchema, cli: PrCliSchema }),
  z.object({ status: z.literal("unsupported"), host: GitHostSchema }),
  z.object({ status: z.literal("noRemote") }),
  z.object({ status: z.literal("failed"), host: GitHostSchema, message: z.string() }),
]);
export type PrLookup = z.infer<typeof PrLookupSchema>;

import { z } from "zod";
import type { ProjectPath } from "./brand.mts";

const ProjectPathOut = z.string().transform((path) => path as ProjectPath);

// 문제 패널에 넣는 진단 (오류·경고만, 줄·열은 1부터)
export const DiagnosticSchema = z.object({
  severity: z.enum(["error", "warning"]),
  message: z.string(),
  code: z.union([z.string(), z.number()]).nullable(),
  startLine: z.number(),
  startColumn: z.number(),
  endLine: z.number(),
  endColumn: z.number(),
});
export type Diagnostic = z.infer<typeof DiagnosticSchema>;

// 파일 하나의 진단 전체 (이전 배치를 교체)
export const DiagnosticsBatchSchema = z.object({
  path: ProjectPathOut,
  diagnostics: z.array(DiagnosticSchema).readonly(),
});
export type DiagnosticsBatch = z.infer<typeof DiagnosticsBatchSchema>;

// 정의 위치 (⌘클릭 이동, 줄·열은 1부터): 프로젝트 안 파일만
export const DefinitionSchema = z.object({ path: ProjectPathOut, line: z.number(), column: z.number() });
export type Definition = z.infer<typeof DefinitionSchema>;

export const DiagnosticsProviderKindSchema = z.enum(["lsp", "tsserver", "bundled"]);

// 실행 중인 TS 서버 (TS-03 상태 바)
export const TsServerInfoSchema = z.object({
  kind: DiagnosticsProviderKindSchema,
  version: z.string(),
  pid: z.number(),
});
export type TsServerInfo = z.infer<typeof TsServerInfoSchema>;

// TS 서버 상태 (TS-03·04): 재시작 중에는 이전 서버 정보를 유지해 기존 진단을 흐리게 표시
export const TsStatusSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("off") }),
  z.object({ state: z.literal("starting") }),
  z.object({ state: z.literal("ready"), server: TsServerInfoSchema }),
  // reason "config": tsconfig·package.json이 바뀌어 저절로 다시 시작 (TS-05), file: 바뀐 설정 파일 (프로젝트 상대 경로)
  z.object({
    state: z.literal("restarting"),
    server: TsServerInfoSchema.nullable(),
    reason: z.literal("config").optional(),
    file: z.string().optional(),
  }),
  z.object({ state: z.literal("crashed"), server: TsServerInfoSchema.nullable(), message: z.string() }),
  z.object({
    state: z.literal("unavailable"),
    reason: z.enum(["noTsconfig", "nodeMissing", "binaryMissing", "untrusted", "startFailed"]),
    version: z.string().optional(),
    message: z.string().optional(),
  }),
]);
export type TsStatus = z.infer<typeof TsStatusSchema>;

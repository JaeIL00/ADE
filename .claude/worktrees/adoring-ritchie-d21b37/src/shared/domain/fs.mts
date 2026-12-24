import { z } from "zod";
import type { ProjectPath } from "./brand.mts";

// 프로젝트 루트 기준 상대 경로 (POSIX 구분자, 루트 자신은 "") — D7
export const ProjectPathSchema = z
  .string()
  .refine((path) => !path.startsWith("/") && !path.includes("\\"), "프로젝트 기준 상대 경로여야 합니다.")
  .refine((path) => !path.split("/").includes(".."), "상위 폴더(..)를 가리킬 수 없습니다.")
  .transform((path) => path as ProjectPath);

// 텍스트로 열 수 있는 최대 크기 (ED-05)
export const MAX_TEXT_FILE_BYTES = 5 * 1024 * 1024;

export const TreeEntrySchema = z.object({
  name: z.string(),
  path: ProjectPathSchema,
  type: z.enum(["file", "dir", "symlink"]),
  ignored: z.boolean(),
});
export type TreeEntry = z.infer<typeof TreeEntrySchema>;

export const FileContentSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), text: z.string(), mtimeMs: z.number() }),
  z.object({ kind: z.literal("binary"), size: z.number() }),
  z.object({ kind: z.literal("tooLarge"), size: z.number() }),
]);
export type FileContent = z.infer<typeof FileContentSchema>;

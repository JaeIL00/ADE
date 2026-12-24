import { z } from "zod";

// 메모리 저장 위치 (목업 14-11): 프로젝트 ./CLAUDE.md(팀과 공유) · 사용자 ~/.claude/CLAUDE.md(모든 프로젝트)
export const MEMORY_SCOPES = ["project", "user"] as const;
export type MemoryScope = (typeof MEMORY_SCOPES)[number];

export const MemoryAppendSchema = z.object({
  scope: z.enum(MEMORY_SCOPES),
  text: z.string().min(1).max(2_000),
});

// 규칙 한 줄 (CLI # 메모리와 같은 목록 표기): 줄바꿈은 공백으로, 앞의 #·- 는 뺌
export const memoryEntryOf = (text: string): string =>
  `- ${text
    .replace(/\s+/g, " ")
    .replace(/^[#\s-]+/, "")
    .trim()}`;

/**
 * 기존 내용 끝에 규칙 한 줄 (마지막 줄바꿈이 없으면 넣고 붙임)
 * @param existing - 지금 파일 내용 (없으면 빈 글)
 */
export const appendMemory = (existing: string, entry: string): string =>
  existing === "" ? `${entry}\n` : `${existing}${existing.endsWith("\n") ? "" : "\n"}${entry}\n`;

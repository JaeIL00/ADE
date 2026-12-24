import { z } from "zod";
import { ProjectPathSchema } from "./fs.mts";

// 코드 검색 (파일 내용): 줄 매칭과 결과 스키마

// 한 줄 일치: 미리보기는 긴 줄을 일치 위치 주변으로 자른 문자열, start는 미리보기 안 일치 위치
export const CodeSearchLineSchema = z.object({
  line: z.number().int().min(1),
  column: z.number().int().min(1),
  preview: z.string(),
  start: z.number().int().min(0),
  length: z.number().int().min(0),
});

// 파일별 결과: count는 일치한 줄 수 전체 (lines는 상한까지만)
export const CodeSearchFileSchema = z.object({
  path: ProjectPathSchema,
  count: z.number().int().min(0),
  lines: z.array(CodeSearchLineSchema).readonly(),
});

export const CodeSearchResultSchema = z.object({
  files: z.array(CodeSearchFileSchema).readonly(),
  // 파일·줄 상한에 걸려 일부만 돌려줌
  truncated: z.boolean(),
});

export type CodeSearchLine = z.infer<typeof CodeSearchLineSchema>;
export type CodeSearchFile = z.infer<typeof CodeSearchFileSchema>;
export type CodeSearchResult = z.infer<typeof CodeSearchResultSchema>;

// 미리보기: 일치 앞 문맥 글자 수 (좁은 사이드 패널에서도 일치가 보이게 짧게), 전체 최대 길이
const PREVIEW_BEFORE = 16;
const PREVIEW_MAX = 200;

// 긴 줄을 일치 위치 주변으로 자르고 앞 공백 제거, 앞을 잘랐으면 "…"
const toPreview = (text: string, index: number, length: number): Pick<CodeSearchLine, "preview" | "start"> => {
  const from = Math.max(0, index - PREVIEW_BEFORE);
  const sliced = text.slice(from, Math.max(from + PREVIEW_MAX, index + length));
  const trimmed = sliced.trimStart();
  const prefix = from > 0 && trimmed.length === sliced.length ? "…" : "";
  return { preview: prefix + trimmed, start: prefix.length + index - from - (sliced.length - trimmed.length) };
};

/**
 * 본문에서 검색어가 든 줄 찾기
 * @param caseSensitive - false면 대소문자 무시
 * @returns 전체 일치 줄 수와 앞에서부터 limit개 줄
 */
export const findLineMatches = (
  text: string,
  query: string,
  caseSensitive: boolean,
  limit: number,
): { readonly count: number; readonly lines: readonly CodeSearchLine[] } => {
  const needle = caseSensitive ? query : query.toLowerCase();
  const matched =
    needle === ""
      ? []
      : text.split("\n").flatMap((raw, index) => {
          const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
          const at = (caseSensitive ? line : line.toLowerCase()).indexOf(needle);
          return at < 0 ? [] : [{ line, index, at }];
        });
  return {
    count: matched.length,
    lines: matched.slice(0, limit).map(({ line, index, at }) => ({
      line: index + 1,
      column: at + 1,
      length: query.length,
      ...toPreview(line, at, query.length),
    })),
  };
};

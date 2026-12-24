import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { type CodeSearchFile, type CodeSearchResult, findLineMatches } from "#shared/domain/code-search.mts";
import type { ProjectPath } from "#shared/domain/brand.mts";

// 한 번에 읽는 파일 수, 읽지 않는 큰 파일, 바이너리 판정 앞부분 크기
const CONCURRENCY = 32;
const MAX_FILE_BYTES = 1024 * 1024;
const SNIFF_BYTES = 8 * 1024;

// 결과 상한: 파일 수, 파일당 줄 수, 전체 줄 수
export const SEARCH_LIMITS = { files: 1000, linesPerFile: 100, lines: 5000 } as const;

// 파일 하나 검색: 심볼릭 링크(루트 밖일 수 있음)·큰 파일·바이너리·읽기 실패는 건너뜀
const searchFile = async (
  root: string,
  path: string,
  query: string,
  caseSensitive: boolean,
): Promise<CodeSearchFile | null> => {
  const absolute = join(root, path);
  const info = await lstat(absolute).catch(() => null);
  const buffer = info?.isFile() && info.size <= MAX_FILE_BYTES ? await readFile(absolute).catch(() => null) : null;
  const text = buffer && !buffer.subarray(0, SNIFF_BYTES).includes(0) ? buffer.toString("utf8") : null;
  const found = text === null ? null : findLineMatches(text, query, caseSensitive, SEARCH_LIMITS.linesPerFile);
  return found && found.count > 0 ? { path: path as ProjectPath, ...found } : null;
};

// 배열을 크기 size씩 나눔
const chunk = <T,>(items: readonly T[], size: number): readonly (readonly T[])[] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));

// 결과 줄 수 합
const lineTotal = (files: readonly CodeSearchFile[]): number => files.reduce((sum, file) => sum + file.lines.length, 0);

/**
 * 프로젝트 파일 내용 검색 (고정 문자열)
 * @param files - 루트 기준 경로 목록 (파일 인덱스)
 * @returns 경로 순 결과, 상한에 걸리면 truncated
 */
export const searchCode = async (
  root: string,
  files: readonly string[],
  query: string,
  caseSensitive: boolean,
): Promise<CodeSearchResult> => {
  const sorted = [...files].sort();
  // 묶음 단위로 순서대로 읽고, 상한에 닿으면 남은 묶음은 건너뜀
  const found = await chunk(sorted, CONCURRENCY).reduce<Promise<readonly CodeSearchFile[]>>(async (previous, batch) => {
    const done = await previous;
    const full = done.length >= SEARCH_LIMITS.files || lineTotal(done) >= SEARCH_LIMITS.lines;
    return full
      ? done
      : [
          ...done,
          ...(await Promise.all(batch.map((path) => searchFile(root, path, query, caseSensitive)))).filter(
            (file): file is CodeSearchFile => file !== null,
          ),
        ];
  }, Promise.resolve([]));
  const limited = found.slice(0, SEARCH_LIMITS.files);
  const truncated =
    found.length > SEARCH_LIMITS.files ||
    lineTotal(found) >= SEARCH_LIMITS.lines ||
    limited.some((file) => file.count > file.lines.length);
  return { files: limited, truncated };
};

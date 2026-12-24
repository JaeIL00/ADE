import type { DiffLine, Hunk } from "#shared/domain/git.mts";

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

const LINE_TYPES: Readonly<Record<string, DiffLine["type"]>> = { "+": "add", "-": "del", " ": "ctx" };

// 헤더 → 빈 hunk (줄 수 생략은 1)
const headerOf = (line: string): Hunk | null => {
  const match = HUNK_HEADER.exec(line);
  return match
    ? {
        oldStart: Number(match[1]),
        oldLines: match[2] === undefined ? 1 : Number(match[2]),
        newStart: Number(match[3]),
        newLines: match[4] === undefined ? 1 : Number(match[4]),
        lines: [],
      }
    : null;
};

/**
 * 한 파일의 unified diff → hunk 목록
 * @returns 바이너리·빈 diff는 빈 배열. "\ No newline at end of file"은 무시
 */
export const parseUnifiedDiff = (text: string): readonly Hunk[] => {
  // 만드는 동안만 줄을 덧붙일 수 있는 hunk (ADR 0002: 줄마다 목록을 복사하지 않음)
  type Building = Omit<Hunk, "lines"> & { readonly lines: DiffLine[] };
  return text.split("\n").reduce<Building[]>((hunks, line) => {
    const header = line.startsWith("@@") ? headerOf(line) : null;
    const current = hunks.at(-1);
    const type = current && !header ? LINE_TYPES[line[0] ?? ""] : undefined;
    header && hunks.push({ ...header, lines: [] });
    current && type && current.lines.push({ type, text: line.slice(1) });
    return hunks;
  }, []);
};

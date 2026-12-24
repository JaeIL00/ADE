import type { ToolCall } from "#shared/domain/tool.mts";

export type DiffLine = { readonly type: "add" | "del" | "ctx"; readonly text: string };

// LCS 표 크기 상한 (넘으면 전체 삭제 + 전체 추가로 표시)
const MAX_CELLS = 250_000;

const linesOf = (text: string): readonly string[] => (text === "" ? [] : text.replace(/\n$/, "").split("\n"));

/**
 * 가벼운 줄 diff (M2-09): 도구 카드의 Edit·Write 미리보기용 (Monaco diff는 검토 패널에서)
 * @returns 삭제·추가·같은 줄 순서 목록
 */
export const lineDiff = (before: string, after: string): readonly DiffLine[] => {
  const a = linesOf(before);
  const b = linesOf(after);
  const fallback = (): readonly DiffLine[] => [
    ...a.map((text) => ({ type: "del" as const, text })),
    ...b.map((text) => ({ type: "add" as const, text })),
  ];
  // lcs[i][j] = a[i..], b[j..]의 최장 공통 부분열 길이 (마지막 행부터 채운 뒤 뒤집음)
  const buildTable = (): readonly (readonly number[])[] => {
    const columns = Array.from({ length: b.length }, (_, k) => b.length - 1 - k);
    return Array.from({ length: a.length + 1 }, (_, k) => a.length - k)
      .reduce<number[][]>((rows, i) => {
        const below = rows.at(-1);
        const row = Array.from({ length: b.length + 1 }, (): number => 0);
        below &&
          columns.forEach((j) => {
            row[j] = a[i] === b[j] ? (below[j + 1] ?? 0) + 1 : Math.max(below[j] ?? 0, row[j + 1] ?? 0);
          });
        rows.push(row);
        return rows;
      }, [])
      .reverse();
  };
  // 표를 따라 한 걸음에 한 줄씩 (걸음 수는 많아야 두 본문 줄 수의 합, 재귀 없이 위치만 옮김)
  const walk = (table: readonly (readonly number[])[]): readonly DiffLine[] => {
    const at = { i: 0, j: 0 };
    return Array.from({ length: a.length + b.length }).flatMap((): readonly DiffLine[] => {
      const { i, j } = at;
      const same = i < a.length && j < b.length && a[i] === b[j];
      const del = !same && i < a.length && (j >= b.length || (table[i + 1]?.[j] ?? 0) >= (table[i]?.[j + 1] ?? 0));
      const add = !same && !del && j < b.length;
      at.i = i + (same || del ? 1 : 0);
      at.j = j + (same || add ? 1 : 0);
      return same
        ? [{ type: "ctx", text: a[i] ?? "" }]
        : del
          ? [{ type: "del", text: a[i] ?? "" }]
          : add
            ? [{ type: "add", text: b[j] ?? "" }]
            : [];
    });
  };
  // 한쪽이 비면(새 파일·전체 삭제) 표 없이 바로
  const trivial = a.length === 0 || b.length === 0;
  return trivial || (a.length + 1) * (b.length + 1) > MAX_CELLS ? fallback() : walk(buildTable());
};

// 추가·삭제 줄 수
export const diffStat = (lines: readonly DiffLine[]): { readonly added: number; readonly removed: number } => ({
  added: lines.filter((line) => line.type === "add").length,
  removed: lines.filter((line) => line.type === "del").length,
});

// 변경 도구의 줄 diff (편집: 이전 → 새, 작성: 빈 내용 → 새), 변경 도구가 아니면 null
export const toolDiff = (tool: ToolCall): readonly DiffLine[] | null =>
  tool.kind === "edit"
    ? lineDiff(tool.oldString, tool.newString)
    : tool.kind === "write"
      ? lineDiff("", tool.content)
      : null;

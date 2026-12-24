// 코드 펜스 시작·끝 (``` 또는 ~~~, 3개 이상)
const FENCE = /^\s{0,3}(`{3,}|~{3,})/;

// 나누는 중의 상태 (함수 안에서만 쓰는 누적값, ADR 0002)
type SplitState = {
  readonly blocks: string[];
  current: string[];
  // 열린 펜스 표식 (닫힐 때까지 빈 줄로 나누지 않음)
  fence: string | null;
};

/**
 * 스트리밍 마크다운을 블록으로 나눔 (ARCH 13): 빈 줄 기준, 코드 펜스 안은 나누지 않음
 * 마지막 블록만 바뀌므로 앞 블록은 파싱 결과를 캐시할 수 있음
 * @returns 블록 문자열 목록 (마지막 블록은 미완성일 수 있음)
 */
export const splitMarkdownBlocks = (text: string): readonly string[] => {
  const state: SplitState = { blocks: [], current: [], fence: null };
  // 쌓인 줄을 블록 하나로 닫음
  const close = (): void => {
    state.current.length > 0 && state.blocks.push(state.current.join("\n"));
    state.current = [];
  };
  text.split("\n").forEach((line) => {
    const marker = FENCE.exec(line)?.[1] ?? null;
    const closes =
      state.fence !== null && marker !== null && marker[0] === state.fence[0] && marker.length >= state.fence.length;
    const opens = state.fence === null && marker !== null;
    const blankOutside = state.fence === null && line.trim() === "";
    blankOutside ? close() : state.current.push(line);
    state.fence = blankOutside ? state.fence : opens ? marker : closes ? null : state.fence;
  });
  close();
  return state.blocks;
};

/**
 * 블록마다 원문에서 시작하는 줄 (1부터): 마크다운 미리보기 블록을 두 번 누르면 그 소스 줄로 (목업 04-07)
 * 블록은 원문 줄을 그대로 이은 것이라 앞에서부터 차례로 찾음
 */
export const blockStartLines = (text: string, blocks: readonly string[]): readonly number[] =>
  blocks.reduce<{ readonly lines: readonly number[]; readonly cursor: number }>(
    (acc, block) => {
      const at = text.indexOf(block, acc.cursor);
      const offset = at < 0 ? acc.cursor : at;
      const line = text.slice(0, offset).split("\n").length;
      return { lines: [...acc.lines, line], cursor: offset + block.length };
    },
    { lines: [], cursor: 0 },
  ).lines;

// 미리보기에서 고쳐 쓰는 블록 하나: 원문 줄 범위와 앞뒤 원문
export type SourceBlock = {
  // 시작 줄 (1부터)
  readonly start: number;
  readonly count: number;
  readonly source: string;
  readonly before: string;
  readonly after: string;
};

/**
 * 원문에서 line에 시작하는 블록 (마크다운 미리보기 블록 편집)
 * @returns 그 줄에서 시작하는 블록이 없으면 null
 */
export const blockAt = (text: string, line: number): SourceBlock | null => {
  const blocks = splitMarkdownBlocks(text);
  const source = blocks[blockStartLines(text, blocks).indexOf(line)];
  const lines = text.split("\n");
  const count = source?.split("\n").length ?? 0;
  return source === undefined
    ? null
    : {
        start: line,
        count,
        source,
        before: lines.slice(0, line - 1).join("\n"),
        after: lines.slice(line - 1 + count).join("\n"),
      };
};

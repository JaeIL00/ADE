import type { IBufferLine, ILink, ILinkProvider, Terminal } from "@xterm/xterm";
import { openablePathOf } from "#shared/domain/html-preview.mts";
import { terminalLinksOf } from "#shared/domain/terminal-links.mts";
import { useOpenBridge } from "../../stores/open-bridge.mts";
import type { WorkspaceScope } from "../../stores/scope.mts";

// 줄 글자와 글자 위치 → 셀 열 (한글처럼 두 칸 글자는 문자열 위치와 열이 달라짐)
const cellText = (
  line: IBufferLine,
  cols: number,
): { readonly text: string; readonly column: readonly number[]; readonly width: readonly number[] } =>
  Array.from({ length: cols }, (_, x) => x).reduce(
    (acc, x) => {
      const cell = line.getCell(x);
      const chars = cell && cell.getWidth() > 0 ? cell.getChars() || " " : "";
      const units = [...Array(chars.length).keys()];
      return {
        text: acc.text + chars,
        column: [...acc.column, ...units.map(() => x)],
        width: [...acc.width, ...units.map(() => cell?.getWidth() ?? 1)],
      };
    },
    { text: "", column: [] as readonly number[], width: [] as readonly number[] },
  );

/**
 * 터미널 출력 링크 (목업 09): 프로젝트 파일 경로:줄:열 → ⌘클릭으로 편집기 그 줄, http(s) 주소 → 기본 브라우저
 * 프로젝트 밖 절대 경로도 검토 패널에 엶 (상대 경로는 프로젝트 기준)
 * @param hint - 올라가면 안내 ("⌘클릭으로 열기"), 벗어나면 null
 * @param scope - 터미널이 속한 작업 공간 범위 (파일을 그 작업 공간 편집기로 엶)
 */
export const createLinkProvider = (
  terminal: Terminal,
  hint: (text: string | null) => void,
  scope: WorkspaceScope,
): ILinkProvider => ({
  provideLinks: (y, callback) => {
    const line = terminal.buffer.active.getLine(y - 1);
    const cells = line ? cellText(line, terminal.cols) : null;
    const { root, openAt } = useOpenBridge.of(scope).getState();
    const links = (cells ? terminalLinksOf(cells.text) : []).flatMap((found): ILink[] => {
      const file = found.kind === "file" && root ? openablePathOf(found.path, root) : null;
      const start = cells?.column[found.start];
      const last = found.end - 1;
      const end = (cells?.column[last] ?? 0) + (cells?.width[last] ?? 1);
      const open =
        found.kind === "url"
          ? () => void window.open(found.url, "_blank")
          : file
            ? () => openAt?.(file, found.line, found.column)
            : null;
      return open && start !== undefined
        ? [
            {
              range: { start: { x: start + 1, y }, end: { x: end, y } },
              text: cells?.text.slice(found.start, found.end) ?? "",
              decorations: { underline: true, pointerCursor: true },
              // 실수로 누르지 않게 ⌘클릭만 (VS Code·터미널 앱 관례)
              activate: (event) => event.metaKey && open(),
              hover: () => hint(found.kind === "url" ? "⌘클릭으로 브라우저에서 열기" : "⌘클릭으로 편집기에서 열기"),
              leave: () => hint(null),
            },
          ]
        : [];
    });
    callback(links.length > 0 ? links : undefined);
  },
});

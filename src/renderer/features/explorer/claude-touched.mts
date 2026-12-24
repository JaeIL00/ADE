import { projectPathOf } from "#shared/domain/html-preview.mts";
import type { ChatTurn } from "../../stores/chat.mts";

/**
 * 이 대화에서 Claude가 고친 파일 (편집·작성 도구가 성공한 것, 프로젝트 기준 경로, 정렬)
 * @returns 같은 내용이면 같은 순서 — useShallow로 구독해 스트리밍 중 트리가 다시 그려지지 않게
 */
export const claudeTouchedPaths = (turns: readonly ChatTurn[], root: string): readonly string[] =>
  [
    ...new Set(
      turns.flatMap((turn) =>
        Object.values(turn.tools).flatMap((tool) => {
          const path =
            (tool.tool.kind === "edit" || tool.tool.kind === "write") && tool.result && !tool.result.isError
              ? projectPathOf(tool.tool.path, root)
              : null;
          return path ? [path] : [];
        }),
      ),
    ),
  ].toSorted();

/**
 * 트리 행이 깜빡일 Claude 수정 시각 (목업 03-04): 파일은 자기, 접힌 폴더는 안쪽 파일 중 가장 최근
 * @returns 없으면 0
 */
export const latestEditOf = (edits: Readonly<Record<string, number>>, path: string, collapsedDir: boolean): number =>
  collapsedDir
    ? Object.entries(edits).reduce(
        (latest, [file, at]) => (file.startsWith(`${path}/`) ? Math.max(latest, at) : latest),
        0,
      )
    : (edits[path] ?? 0);

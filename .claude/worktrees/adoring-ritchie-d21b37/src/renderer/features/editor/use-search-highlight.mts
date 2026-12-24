import { useEffect } from "react";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { useLayoutStore } from "../../stores/layout.mts";
import { useSearchStore } from "../../stores/search.mts";
import type { MountedEditor } from "./use-gutter.mts";

// 검색어 강조 (본문·스크롤 막대)
const MATCH_CLASS = "search-match";

// 스크롤 막대 표시 색: 테마 토큰을 실제 색으로
const warningColor = (): string =>
  getComputedStyle(document.documentElement).getPropertyValue("--warning").trim() || "orange";

// 코드 검색 패널이 열려 있을 때의 검색 조건 (아니면 null)
const useActiveSearch = (): { readonly query: string; readonly caseSensitive: boolean } | null => {
  const open = useLayoutStore((state) => state.activity === "search" && !state.collapsed.side);
  const query = useSearchStore((state) => state.query);
  const caseSensitive = useSearchStore((state) => state.caseSensitive);
  return open && query.trim() !== "" ? { query, caseSensitive } : null;
};

/**
 * 코드 검색어 강조: 액티비티 바의 코드 검색 패널이 열려 있을 때만, 본문이 바뀌면 다시 계산
 */
export const useSearchHighlight = (mounted: MountedEditor | null, path: ProjectPath): void => {
  const search = useActiveSearch();
  const query = search?.query ?? null;
  const caseSensitive = search?.caseSensitive ?? false;
  useEffect(() => {
    const model = mounted?.editor.getModel();
    const collection = query !== null ? mounted?.editor.createDecorationsCollection() : undefined;
    const color = warningColor();
    const apply = (): void =>
      void collection?.set(
        (model?.findMatches(query ?? "", false, false, caseSensitive, null, false) ?? []).map((match) => ({
          range: match.range,
          options: {
            inlineClassName: MATCH_CLASS,
            overviewRuler: { color, position: mounted?.monaco.editor.OverviewRulerLane.Center ?? 2 },
          },
        })),
      );
    apply();
    const listener = collection ? model?.onDidChangeContent(apply) : undefined;
    return () => {
      listener?.dispose();
      collection?.clear();
    };
    // 같은 에디터에서 탭(모델)이 바뀌어도 다시 계산
  }, [mounted, path, query, caseSensitive]);
};

import { useEffect, useState } from "react";
import { useScope } from "../../stores/scope.mts";
import { Button } from "../../components/ui/Button.tsx";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { useWorkspacesStore } from "./use-workspaces.mts";
import { IdentityDot } from "./WorkspaceTile.tsx";
import { isMultiWorkspace } from "./workspace-model.mts";

type Located = { readonly id: string; readonly name: string; readonly color: number; readonly path: string };

// 입력이 멈춘 뒤 찾기
const LOCATE_DEBOUNCE_MS = 250;

/**
 * ⌘P "다른 곳에 있음" (설계 4.8, 목업 17-08): 지금 작업 공간에 없고 다른 작업 공간에만 있는 파일의 위치만
 * 내용은 보이지 않고 [들어가서 열기]로 (층 2에 다른 작업 공간이 섞이지 않게)
 */
export const ElsewhereFiles: React.FC<{ readonly query: string; readonly onDone: () => void }> = ({
  query,
  onDone,
}) => {
  const scope = useScope();
  const multi = useWorkspacesStore((state) => isMultiWorkspace(state.snapshot));
  const [found, setFound] = useState<{ readonly query: string; readonly items: readonly Located[] }>({
    query: "",
    items: [],
  });
  useEffect(() => {
    const timer =
      multi && query.trim() !== "" && hasAdeBridge()
        ? setTimeout(
            () =>
              void window.ade
                .invoke("workspaces.locate", { query: query.trim(), workspaceId: scope.id })
                .then((result) => setFound({ query, items: result.ok ? result.value : [] })),
            LOCATE_DEBOUNCE_MS,
          )
        : null;
    return () => {
      timer && clearTimeout(timer);
    };
  }, [multi, query, scope]);
  const items = found.query === query ? found.items : [];
  return items.length > 0 ? (
    <div data-component="ElsewhereFiles" className="mt-stack-sm flex w-full flex-col gap-1 text-left">
      <span className="text-caption text-fg-tertiary">다른 작업 공간에 있음 (커밋된 파일, 들어가서 엽니다)</span>
      {items.map((item) => (
        <div key={`${item.id}:${item.path}`} className="flex items-center gap-2 text-callout">
          <IdentityDot color={item.color} />
          <span className="shrink-0 text-fg-secondary">{item.name}</span>
          <span className="min-w-0 flex-1 truncate text-fg">{item.path}</span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              onDone();
              void window.ade.invoke("workspaces.enterAndOpen", { id: item.id, path: item.path });
            }}
          >
            들어가서 열기
          </Button>
        </div>
      ))}
    </div>
  ) : null;
};

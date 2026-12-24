import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/Popover.tsx";
import { useScope } from "../../stores/scope.mts";
import { useWorkspacesStore } from "./use-workspaces.mts";
import { displayNameOf } from "./workspace-model.mts";

/**
 * 겹침 표시 (설계 6.4.2): 다른 작업 공간도 같은 파일을 고치는 중이면 ⚠ — 누르면 어느 작업 공간인지만
 * 정보일 뿐 아무것도 막지 않음. 내용은 [브랜치 비교]나 그 작업 공간에 들어가서
 */
export const OverlapMark: React.FC<{ readonly path: string }> = ({ path }) => {
  const selfId = useScope().id;
  const overlap = useWorkspacesStore(
    (state) => state.snapshot.runtime[selfId]?.overlaps.find((item) => item.path === path) ?? null,
  );
  const items = useWorkspacesStore((state) => state.snapshot.items);
  const names = overlap
    ? overlap.with.map((id) => {
        const info = items.find((item) => item.id === id);
        return info ? displayNameOf(info) : id;
      })
    : [];
  return overlap ? (
    <Popover>
      <PopoverTrigger
        data-component="OverlapMark"
        aria-label={`다른 작업 공간과 겹침: ${names.join(", ")}`}
        className="shrink-0 rounded-md px-1 text-caption text-warning hover:bg-hover"
      >
        ⚠
      </PopoverTrigger>
      <PopoverContent side="bottom" material="solid">
        <span className="font-semibold">다른 작업 공간과 겹치는 파일</span>
        <code className="text-caption">{path}</code>
        {names.map((name) => (
          <span key={name} className="text-caption text-fg-secondary">
            {name}도 고치는 중
          </span>
        ))}
        <span className="text-caption text-fg-tertiary">
          먼저 병합하는 쪽이 이깁니다. 다른 쪽은 병합 후 [기준 반영]으로 충돌을 해결합니다.
        </span>
      </PopoverContent>
    </Popover>
  ) : null;
};

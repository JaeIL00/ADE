import { useWorkspacesStore } from "./use-workspaces.mts";
import { useScope } from "../../stores/scope.mts";
import { colorVarOf, isMultiWorkspace, selfInfoOf } from "./workspace-model.mts";

/**
 * 맥락 색 선 (설계 4.8 신호 2): 타이틀 바 바로 아래 창 전체 너비 3px. 작업 공간 1개면 없음
 * 장식이라 읽지 않고, 들어갔다는 안내는 aria-live로 한 번 (12장)
 */
export const ContextLine: React.FC = () => {
  const snapshot = useWorkspacesStore((state) => state.snapshot);
  const selfId = useScope().id;
  const announce = useWorkspacesStore((state) => state.announce);
  const info = selfInfoOf(snapshot, selfId);
  const show = isMultiWorkspace(snapshot) && info !== null;
  return (
    <>
      {show && (
        <div
          aria-hidden
          data-component="ContextLine"
          className="h-(--context-line-h) w-full shrink-0"
          style={{ backgroundColor: colorVarOf(info.color) }}
        />
      )}
      <span aria-live="polite" className="sr-only">
        {announce}
      </span>
    </>
  );
};

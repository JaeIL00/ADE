import { Badge } from "../../components/ui/Badge.tsx";
import { Icon } from "../../theme/icons.tsx";
import { useScope } from "../../stores/scope.mts";
import { setSwitcherOpen, useWorkspacesStore } from "./use-workspaces.mts";
import { IdentityDot } from "./WorkspaceTile.tsx";
import { displayNameOf, isMultiWorkspace, selfInfoOf } from "./workspace-model.mts";

type ScopeHeadProps = {
  readonly branch?: string | null | undefined;
  // 브랜치 이름 대신 넣을 컨트롤 (탐색기 브랜치 캡슐). 있으면 작업 공간이 하나여도 보임
  readonly branchSlot?: React.ReactNode;
};

/**
 * 범위 머리 (설계 4.8 신호 4): 탐색기·코드 검색·Git·대화 목록 패널 머리에 "● token-refresh ⌄ · claude/token-refresh"
 * 이 패널이 지금 작업 공간만 보여 준다는 표지. 누르면 전환기 (작업 공간이 하나면 없음)
 */
export const ScopeHead: React.FC<ScopeHeadProps> = ({ branch, branchSlot }) => {
  const snapshot = useWorkspacesStore((state) => state.snapshot);
  const selfId = useScope().id;
  const info = selfInfoOf(snapshot, selfId);
  const scoped = isMultiWorkspace(snapshot) ? info : null;
  const shownBranch = branch ?? info?.branch ?? null;
  return scoped || branchSlot ? (
    <div className="flex shrink-0 items-center gap-1 px-inset-panel pb-1">
      {scoped && (
        <button
          type="button"
          data-component="ScopeHead"
          onClick={() => setSwitcherOpen(true)}
          className="flex h-control-sm min-w-0 items-center gap-1 rounded-md px-1 text-caption text-fg-secondary hover:bg-hover hover:text-fg"
        >
          <IdentityDot color={scoped.color} />
          <span className="truncate font-semibold text-fg">{displayNameOf(scoped)}</span>
          <Icon concept="dropdown" size={12} className="shrink-0 text-fg-tertiary" />
          {!branchSlot && shownBranch && <span className="min-w-0 truncate text-fg-tertiary">· {shownBranch}</span>}
        </button>
      )}
      {branchSlot}
    </div>
  ) : null;
};

/**
 * 입력 받는 쪽 칩 (설계 4.8 신호 5): 대화 입력 칸 맨 앞 "● token-refresh" — 보내는 메시지가 어느 Claude에게 가는지
 * 작업 공간이 하나면 숨김
 */
export const ComposerTargetChip: React.FC = () => {
  const snapshot = useWorkspacesStore((state) => state.snapshot);
  const selfId = useScope().id;
  const info = selfInfoOf(snapshot, selfId);
  return isMultiWorkspace(snapshot) && info ? (
    <Badge data-component="ComposerTargetChip" className="self-start">
      <IdentityDot color={info.color} />
      {info.name}
    </Badge>
  ) : null;
};

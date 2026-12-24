import type { GitBranch } from "#shared/domain/git.mts";
import { Icon } from "../../theme/icons.tsx";
import { BranchMenu } from "../git/BranchMenu.tsx";
import type { BranchActions } from "../git/use-branch-actions.mts";

type BranchCapsuleProps = {
  readonly branch: GitBranch;
  readonly actions: BranchActions;
  // Claude가 작업 중 (전환 전 확인)
  readonly busy: boolean;
};

/**
 * 탐색기 범위 머리의 브랜치 캡슐 (GT-09): 지금 브랜치와 앞섬·뒤처짐, 누르면 브랜치 메뉴
 * 브랜치 전환은 탐색기에서만 (타이틀 바·Git 패널에는 없음). 0인 앞섬·뒤처짐은 숨김
 */
export const BranchCapsule: React.FC<BranchCapsuleProps> = ({ branch, actions, busy }) => {
  const ahead = branch.upstream && branch.ahead > 0 ? `↑${branch.ahead}` : null;
  const behind = branch.upstream && branch.behind > 0 ? `↓${branch.behind}` : null;
  return (
    <BranchMenu
      branch={branch}
      actions={actions}
      busy={busy}
      triggerComponent="BranchCapsule"
      triggerLabel={`브랜치 ${branch.head}${ahead ? ` 보낼 커밋 ${branch.ahead}개` : ""}${behind ? ` 받을 커밋 ${branch.behind}개` : ""}`}
      triggerClassName="flex h-control-sm min-w-0 items-center gap-1 rounded-md px-1 text-caption text-fg-secondary hover:bg-hover hover:text-fg data-popup-open:bg-pressed"
    >
      <Icon concept="git" size={12} className="shrink-0" />
      <span className="min-w-0 truncate">{branch.detached ? branch.head.slice(0, 7) : branch.head}</span>
      {(ahead || behind) && (
        <span className="shrink-0 text-fg-tertiary numeric">{[ahead, behind].filter(Boolean).join(" ")}</span>
      )}
      <Icon concept="dropdown" size={12} className="shrink-0 text-fg-tertiary" />
    </BranchMenu>
  );
};

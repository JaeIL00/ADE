import { type WorkspaceState, isQuiet } from "#shared/domain/workspace-status.mts";
import { cn } from "../../lib/cn.mts";
import { type WorkspaceRow, colorVarOf, hasSuggestionOf, tintOf } from "./workspace-model.mts";
import { Spinner } from "../../components/ui/Spinner.tsx";
import { Icon } from "../../theme/icons.tsx";

// 상태 배지 (설계 5.1 · 17-07): 가장 높은 하나만, 색만으로 구분하지 않게 기호와 함께 (12장)
export const StateBadge: React.FC<{
  readonly state: WorkspaceState;
  readonly missing: boolean;
  // Claude 제안이 있음 (목업 24-14: 레일 "Claude 제안" 점)
  readonly suggestion?: boolean;
}> = ({ state, missing, suggestion = false }) =>
  missing ? (
    <span className="workspace-badge bg-warning text-on-status">!</span>
  ) : state.kind === "approval" ? (
    <span data-approval-glow className="workspace-badge bg-warning text-on-status numeric">
      {state.count}
    </span>
  ) : state.kind === "question" ? (
    <span className="workspace-badge bg-warning text-on-status">?</span>
  ) : state.kind === "error" || (state.kind === "setup" && state.failed) ? (
    <span className="workspace-badge bg-danger text-on-danger">!</span>
  ) : state.kind === "rateLimit" ? (
    <span className="workspace-badge bg-info text-on-status">⏸</span>
  ) : isQuiet(state) ? (
    <span data-state="quiet" className="workspace-badge bg-surface-raised text-warning">
      –
    </span>
  ) : state.kind === "running" ? (
    <span className="workspace-badge bg-surface-raised">
      <span className="size-2 animate-pulse rounded-full bg-accent" />
    </span>
  ) : state.kind === "queued" ? (
    <span className="workspace-badge bg-surface-raised text-fg-secondary">⋯</span>
  ) : state.kind === "setup" ? (
    <span className="workspace-badge bg-surface-raised text-info">
      <Spinner />
    </span>
  ) : state.kind === "unseen" || suggestion ? (
    <span className="workspace-badge-dot bg-accent" />
  ) : null;

// 정체성 점 (캡슐·범위 머리·입력 받는 쪽 칩)
export const IdentityDot: React.FC<{ readonly color: number; readonly className?: string }> = ({
  color,
  className,
}) => (
  <span
    aria-hidden
    className={cn("inline-block size-4 shrink-0 rounded-full", className)}
    style={{ backgroundColor: colorVarOf(color) }}
  />
);

// 메모 표시 (왼쪽 아래): 보류 등으로 남겨 둔 작업 공간을 레일에서 가려 봄, 내용은 hover 카드
export const NoteBadge: React.FC = () => (
  <span data-component="WorkspaceNoteBadge" className="workspace-note-badge bg-warning text-on-status">
    <Icon concept="note" size={12} />
  </span>
);

/**
 * 레일 아이콘 36×36 (4.4): 정체성 색 16% 바탕 + 브랜치 이름 두 글자
 * 지금 작업 공간은 2px 정체성 색 테두리, 메모가 있으면 왼쪽 아래 표시
 */
export const WorkspaceTile: React.FC<{ readonly row: WorkspaceRow }> = ({ row }) => (
  <span
    className={cn(
      "relative flex size-(--rail-tile) items-center justify-center rounded-lg text-caption font-semibold",
      row.info.missing && "opacity-50",
    )}
    style={{
      backgroundColor: tintOf(row.info.color),
      color: colorVarOf(row.info.color),
      boxShadow: row.active ? `inset 0 0 0 2px ${colorVarOf(row.info.color)}` : undefined,
    }}
  >
    {row.initials}
    <StateBadge state={row.state} missing={row.info.missing} suggestion={hasSuggestionOf(row)} />
    {row.info.note && <NoteBadge />}
  </span>
);

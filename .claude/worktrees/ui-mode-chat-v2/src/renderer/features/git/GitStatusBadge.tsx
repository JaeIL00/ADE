import { cn } from "../../lib/cn.mts";
import { Icon } from "../../theme/icons.tsx";
import { GIT_BADGE_ICON, GIT_BADGE_LABEL, GIT_BADGE_TEXT, type GitBadge } from "../explorer/tree-model.mts";

/**
 * Git 상태 배지 (DS 3.6): 색 + 모양 글리프, 뜻은 툴팁·읽기 프로그램 이름
 * Git 패널 행·최근 커밋 파일·턴 변경 요약이 같은 표시
 */
export const GitStatusBadge: React.FC<{ readonly badge: GitBadge; readonly component?: string }> = ({
  badge,
  component,
}) => (
  <span
    role="img"
    data-component={component}
    data-badge={badge}
    title={GIT_BADGE_LABEL[badge]}
    aria-label={GIT_BADGE_LABEL[badge]}
    className={cn("flex w-6 shrink-0 justify-center", GIT_BADGE_TEXT[badge])}
  >
    <Icon concept={GIT_BADGE_ICON[badge]} size={16} />
  </span>
);

import { cn } from "../../lib/cn.mts";

/**
 * 경로 한 줄: 넘치면 앞을 줄임 ("…/team/app") — 같은 이름 프로젝트를 가르는 건 끝쪽 상위 폴더라서
 * (끝을 줄이면 바로 그 부분이 잘렸음). 오른쪽→왼쪽 상자 안에 왼쪽→오른쪽 격리로 글자 순서는 그대로
 */
export const PathText: React.FC<{ readonly path: string; readonly className?: string }> = ({ path, className }) => (
  <span dir="rtl" title={path} className={cn("truncate text-left", className)}>
    <bdi dir="ltr">{path}</bdi>
  </span>
);

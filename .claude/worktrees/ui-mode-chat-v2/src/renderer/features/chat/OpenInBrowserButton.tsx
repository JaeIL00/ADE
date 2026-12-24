import { IconButton } from "../../components/ui/IconButton.tsx";
import { useTurnActions } from "./turn-actions.mts";

/**
 * 브라우저에서 열기 (백로그 7): Claude가 만든 HTML 파일을 기본 브라우저로
 * @param target - 절대 경로 또는 프로젝트 기준 경로
 */
export const OpenInBrowserButton: React.FC<{ readonly target: string; readonly name: string }> = ({ target, name }) => {
  const actions = useTurnActions();
  return actions ? (
    <IconButton
      icon="openInBrowser"
      label="브라우저에서 열기"
      ariaLabel={`${name} 브라우저에서 열기`}
      onClick={() => actions.openInBrowser(target)}
    />
  ) : null;
};

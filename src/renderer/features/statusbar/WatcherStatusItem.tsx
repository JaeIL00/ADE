import type { WatcherStatus } from "#shared/domain/fs-events.mts";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "../../components/ui/Menu.tsx";
import { watcherStatusView } from "./watcher-status.mts";

type WatcherStatusItemProps = {
  readonly status: WatcherStatus | undefined;
  readonly onRestart: () => void;
};

/**
 * 상태 바 파일 감시 항목: 폴링(제한)일 때만 경고로 표시, 누르면 감시 다시 시작
 */
export const WatcherStatusItem: React.FC<WatcherStatusItemProps> = ({ status, onRestart }) => {
  const view = watcherStatusView(status);
  return view ? (
    <Menu>
      <MenuTrigger
        data-component="WatcherStatusItem"
        title={view.title}
        className="hit-area relative flex h-full items-center gap-1 rounded-xs px-1 hover:bg-hover"
      >
        {view.text}
      </MenuTrigger>
      <MenuContent side="top" align="start">
        <MenuItem onClick={onRestart}>파일 감시 다시 시작</MenuItem>
      </MenuContent>
    </Menu>
  ) : null;
};

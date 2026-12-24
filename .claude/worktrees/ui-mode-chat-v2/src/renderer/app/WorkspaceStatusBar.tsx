import { SavedStatusItem } from "../features/editor/SavedStatusItem.tsx";
import { BlameStatusItem } from "../features/git/BlameStatusItem.tsx";
import { blameTargetOf } from "../features/git/blame-model.mts";
import { type StatusItem, StatusBar } from "../features/statusbar/StatusBar.tsx";
import { WorkspaceStatusItem } from "../features/workspaces/WorkspaceStatusItem.tsx";
import { type WorkspaceClient, useGitBlame } from "../queries/fs.mts";
import { useEditorStore } from "../stores/editor.mts";

type WorkspaceStatusBarProps = {
  readonly client: WorkspaceClient;
  readonly start: readonly StatusItem[];
  readonly end: readonly StatusItem[];
};

/**
 * 작업 화면 상태 바: 받은 항목 앞에 저장 확인·커서 줄 작성자 항목을 더함
 * 작성자 조회를 여기서 구독해, 탭 전환·저장 전 변경·조회 완료 때 작업 화면 전체가 다시 그려지지 않게 함
 */
export const WorkspaceStatusBar: React.FC<WorkspaceStatusBarProps> = ({ client, start, end }) => {
  const blamePath = useEditorStore(blameTargetOf);
  const blameAuthors = useGitBlame(client, blamePath);
  // 조회된 파일만: git 저장소가 아니거나 untracked면 항목·구분선 없음
  const blame: readonly StatusItem[] =
    blamePath !== null && blameAuthors.length > 0
      ? [
          {
            id: "blame",
            title: "이 줄을 마지막으로 커밋한 사람",
            content: <BlameStatusItem path={blamePath} authors={blameAuthors} />,
          },
        ]
      : [];
  // 저장됨은 보일 때만 내용이 있음 (빈 항목은 구분선과 함께 숨음, DS 11.14)
  const saved: StatusItem = { id: "saved", content: <SavedStatusItem /> };
  // 작업 공간 주의 요약 (설계 4.6): 작업 공간이 하나면 숨김
  const workspaces: StatusItem = { id: "workspaces", content: <WorkspaceStatusItem /> };
  return <StatusBar start={[workspaces, ...start]} end={[saved, ...blame, ...end]} />;
};

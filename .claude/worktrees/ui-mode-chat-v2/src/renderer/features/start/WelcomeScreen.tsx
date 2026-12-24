import { useState } from "react";
import appIconUrl from "../../../../resources/icon.png?url";
import { cn } from "../../lib/cn.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { droppedPathOf } from "./start-model.mts";
import { Button } from "../../components/ui/Button.tsx";
import { Kbd } from "../../components/ui/Kbd.tsx";
import { type RecentProjectItem, RecentProjectList } from "./RecentProjectList.tsx";

type WelcomeScreenProps = {
  readonly recent: readonly RecentProjectItem[];
  readonly now: number;
  readonly busy: boolean;
  // 여는 중인 프로젝트 경로 (최근 목록에서 열었으면 그 행이 진행을 보이고 "폴더 열기" 버튼은 돌지 않음)
  readonly opening?: string | null;
  // Workspace Host 연결 전에는 열 수 없음 (연결 전 클릭은 실패하므로 비활성)
  readonly ready: boolean;
  readonly error: string | null;
  readonly onOpenFolder: () => void;
  readonly onOpenRecent: (root: string) => void;
  readonly onRemoveRecent: (root: string) => void;
  // 끌어다 놓은 폴더 열기 (목업 01-01)
  readonly onOpenPath: (root: string) => void;
  // 최근 프로젝트 ⌘1~9 바로 열기를 받을지 (신뢰 확인 시트가 위에 떠 있으면 꺼 둠)
  readonly shortcuts?: boolean;
};

// 끌어다 놓기 받을 내용: 파일(Finder) 또는 파일 주소 목록
const carriesFolder = (event: React.DragEvent): boolean =>
  event.dataTransfer.types.includes("Files") || event.dataTransfer.types.includes("text/uri-list");

// 시작 화면 (DS 11.18, 목업 WelcomeScreen): 중앙 정렬, 최대 560px. 창 어디에 폴더를 놓아도 열림 (목업 01-01)
export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  recent,
  now,
  busy,
  opening = null,
  ready,
  error,
  onOpenFolder,
  onOpenRecent,
  onRemoveRecent,
  onOpenPath,
  shortcuts = true,
}) => {
  const [dropping, setDropping] = useState(false);
  const canOpen = ready && !busy;
  return (
    // 세로 가운데보다 조금 위 (아래 여백을 더 줘서 시선 높이에 맞춤)
    <main
      data-component="WelcomeScreen"
      data-dropping={dropping || undefined}
      onDragOver={(event) => {
        const accept = canOpen && carriesFolder(event);
        accept && event.preventDefault();
        accept && (event.dataTransfer.dropEffect = "copy");
        accept !== dropping && setDropping(accept);
      }}
      // 안쪽 요소로 옮겨 가는 것은 떠난 것이 아님
      onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setDropping(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDropping(false);
        const paths = [...event.dataTransfer.files].map((file) =>
          hasAdeBridge() ? window.ade.getPathForFile(file) : "",
        );
        const root = canOpen ? droppedPathOf(paths, event.dataTransfer.getData("text/uri-list")) : null;
        root && onOpenPath(root);
      }}
      // 놓을 수 있을 때 창 전체를 액센트로 (어디에 놓아도 된다는 것을 보여 줌)
      className={cn(
        "flex flex-1 items-center justify-center overflow-y-auto p-inset-page",
        dropping && "bg-accent-subtle inset-ring-2 inset-ring-accent",
      )}
    >
      <div className="flex w-full max-w-(--welcome-max) flex-col gap-stack-xl pb-10">
        <div className="flex flex-col gap-stack-xs">
          {/* 앱 아이콘 (macOS 웰컴 창 관례): 투명 여백 6px만큼 당겨 둥근 사각형 가장자리를 글자 정렬선에 맞춤 */}
          <img
            src={appIconUrl}
            alt=""
            aria-hidden
            draggable={false}
            className="mb-stack-sm -ml-3 size-(--welcome-icon)"
          />
          <h1 className="font-display text-large-title text-fg">Claude ADE</h1>
          <p className="text-body text-fg-secondary">채팅으로 코딩하고, 변경을 확인하고, 커밋까지 한 화면에서.</p>
        </div>
        <div className="flex items-center gap-stack-md">
          <Button
            variant="primary"
            size="lg"
            // 누른 자리에서 진행: 최근 행을 열면 그 행이 돌고 이 버튼은 그대로 (예전엔 누르지 않은 이 버튼이 돌았음)
            loading={!ready || (busy && !recent.some((project) => project.root === opening))}
            disabled={!ready || busy}
            onClick={onOpenFolder}
          >
            폴더 열기
            <Kbd shortcut="workspace.openFolder" className="bg-transparent text-current" />
          </Button>
          <span className="text-callout text-fg-secondary">또는 폴더를 이 창에 끌어다 놓기</span>
        </div>
        {error && (
          <p role="alert" className="text-callout text-danger">
            {error}
          </p>
        )}
        {recent.length > 0 && (
          <RecentProjectList
            projects={recent}
            now={now}
            disabled={!ready || busy}
            onOpen={onOpenRecent}
            onRemove={onRemoveRecent}
            shortcuts={shortcuts}
            opening={opening}
          />
        )}
      </div>
    </main>
  );
};

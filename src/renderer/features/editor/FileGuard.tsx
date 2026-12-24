import type { EditorTab } from "../../stores/editor.mts";
import { formatBytes } from "#shared/domain/attachment.mts";
import { Badge } from "../../components/ui/Badge.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { EmptyState } from "../../components/ui/EmptyState.tsx";
import { errorToast, useToast } from "../../components/ui/Toast.tsx";
import { invokeMain } from "../explorer/use-path-actions.mts";
import { binaryFormatOf, overLimitText } from "./file-guard-model.mts";

type FileGuardProps = {
  readonly tab: EditorTab;
  readonly root: string;
};

/**
 * 바이너리·용량 초과 안내 (ED-05, 목업 04-08): 내용을 불러오지 않고, 무엇인지(형식·크기)와 열 길(기본 앱·Finder)
 * 예전엔 "열 수 없습니다" + 경로뿐인 막다른 화면이라 파일을 보려면 탐색기로 돌아가 우클릭해야 했음
 */
export const FileGuard: React.FC<FileGuardProps> = ({ tab, root }) => {
  const toast = useToast();
  // Main 명령 실패는 토스트 (실행 파일 거부·여는 앱 없음 등 — 이유와 다음 행동은 Main 문구)
  const run = async (command: "fs.openDefault" | "fs.reveal"): Promise<void> => {
    const error = await invokeMain(() => window.ade.invoke(command, { root, path: tab.path }));
    error && toast.add(errorToast(error));
  };
  const binary = tab.kind === "binary";
  return (
    <EmptyState
      component="FileGuard"
      icon={binary ? "fileBinary" : "fileTooLarge"}
      // 제목은 결과, 이유는 설명 한 줄 (DS 13.1)
      title={binary ? "바이너리 파일은 표시할 수 없습니다" : "파일이 커서 열지 않았습니다"}
      description={
        binary ? (
          <span className="numeric">
            {binaryFormatOf(tab.path)} · {formatBytes(tab.size ?? 0)}
          </span>
        ) : (
          <span className="inline-flex flex-wrap items-center justify-center gap-3">
            <Badge tone="warning">{overLimitText(tab.size ?? 0)}</Badge>큰 파일은 에디터와 Claude의 응답을 느리게
            만듭니다.
          </span>
        )
      }
      actions={
        <>
          <Button size="sm" onClick={() => void run("fs.openDefault")}>
            기본 앱으로 열기
          </Button>
          <Button size="sm" variant="plain" onClick={() => void run("fs.reveal")}>
            Finder에서 보기
          </Button>
        </>
      }
    />
  );
};

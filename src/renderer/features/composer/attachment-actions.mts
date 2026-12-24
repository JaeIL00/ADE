import { createContext, useContext } from "react";
import type { FileContent } from "#shared/domain/fs.mts";

// 첨부 미리보기가 쓰는 동작: App이 Workspace Host·Main으로 연결
export type AttachmentActions = {
  // 프로젝트 파일 내용 (실패하면 null)
  readonly readFile: (path: string) => Promise<FileContent | null>;
  readonly openFile: (path: string) => void;
  // 업로드 폴더에 복사한 프로젝트 밖 파일을 Finder에서
  readonly reveal: (absolutePath: string) => void;
};

// 보낸 메시지(memo 턴)에서도 쓰므로 props 대신 컨텍스트
export const AttachmentActionsContext = createContext<AttachmentActions | null>(null);

export const useAttachmentActions = (): AttachmentActions | null => useContext(AttachmentActionsContext);

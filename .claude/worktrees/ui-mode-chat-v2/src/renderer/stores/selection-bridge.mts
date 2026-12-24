import { createScoped } from "./scope.mts";
import type { Attachment, CodeSelection } from "#shared/domain/attachment.mts";
import type { ProjectPath } from "#shared/domain/brand.mts";

// 에디터 ↔ 입력창 선택 영역 연결 (백로그 3): 서로의 컴포넌트를 몰라도 되도록
type SelectionBridge = {
  // 텍스트 포커스가 있는 에디터의 선택 읽기 (포커스가 없으면 null)
  readonly reader: (() => CodeSelection | null) | null;
  // 보이는 탭 컴포저의 UI 대상 수 (대상 옆 입력창의 모은 수 배지·5개 제한)
  readonly uiTargets: number;
  // 입력창 첨부에 추가 (작업 공간이 연결)
  readonly onAdd: ((selection: CodeSelection) => void) | null;
  // 다른 화면(문제 패널 등)이 만든 첨부를 입력창에 추가
  readonly onAttach: ((attachment: Attachment) => void) | null;
  // 포커스가 있는 터미널의 선택한 출력 읽기 (TM-06, 선택이 없으면 null)
  readonly terminalReader: (() => string | null) | null;
  // 프로젝트 파일을 첨부 (탐색기 "채팅에 첨부"와 같은 준비 — 이미지 미리보기 막대 등)
  readonly onAttachFile: ((path: ProjectPath) => void) | null;
};

export const useSelectionBridge = createScoped<SelectionBridge>(() => ({
  reader: null,
  onAdd: null,
  onAttach: null,
  terminalReader: null,
  onAttachFile: null,
  uiTargets: 0,
}));

// 프로젝트 파일을 대화 첨부로 (목업 04-06 이미지 막대 "채팅에 첨부")
export const attachFileToChat = (path: ProjectPath): void => useSelectionBridge.getState().onAttachFile?.(path);

// 만든 첨부를 대화 입력창에 (TS-07 진단 등)
export const addAttachmentToChat = (attachment: Attachment): void =>
  useSelectionBridge.getState().onAttach?.(attachment);

// 선택 영역을 대화 첨부로
export const addSelectionToChat = (selection: CodeSelection): void => useSelectionBridge.getState().onAdd?.(selection);

// 포커스된 에디터의 선택 (⌘L: 입력창으로 옮기기 전에 읽음)
export const readFocusedSelection = (): CodeSelection | null => useSelectionBridge.getState().reader?.() ?? null;

// 포커스된 터미널의 선택한 출력 (⌘L: 입력창으로 옮기기 전에 읽음)
export const readFocusedTerminalSelection = (): string | null =>
  useSelectionBridge.getState().terminalReader?.() ?? null;

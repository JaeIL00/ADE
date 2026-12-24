// 창을 닫기 전 확인할 상태 (Renderer가 알림): 저장 안 한 파일, Claude 실행 중
export type CloseGuard = {
  readonly unsavedFiles: readonly string[];
  readonly running: boolean;
};

export type ClosePrompt = { readonly message: string; readonly detail: string; readonly confirm: string };

export const NO_GUARD: CloseGuard = { unsavedFiles: [], running: false };

const fileName = (path: string): string => path.split("/").at(-1) ?? path;

// "a.ts", "a.ts 외 2개 파일"
const filesLabel = (files: readonly string[]): string =>
  files.length > 1 ? `${fileName(files[0] ?? "")} 외 ${files.length - 1}개 파일` : fileName(files[0] ?? "");

/**
 * 닫기 확인 문구 (HIG: 데이터를 잃기 전에 경고). 잃을 것이 없으면 null
 * @returns 메시지·설명·확인 버튼 이름
 */
export const closePromptOf = ({ unsavedFiles, running }: CloseGuard): ClosePrompt | null => {
  const unsaved = unsavedFiles.length > 0;
  return unsaved && running
    ? {
        message: "저장하지 않은 변경 사항이 있고 Claude가 작업 중입니다.",
        detail: `창을 닫으면 ${filesLabel(unsavedFiles)}의 변경 사항이 사라지고 진행 중인 작업이 중단됩니다.`,
        confirm: "저장하지 않고 닫기",
      }
    : unsaved
      ? {
          message: "저장하지 않은 변경 사항이 있습니다.",
          detail: `창을 닫으면 ${filesLabel(unsavedFiles)}의 변경 사항이 사라집니다.`,
          confirm: "저장하지 않고 닫기",
        }
      : running
        ? {
            message: "Claude가 작업 중입니다.",
            detail: "창을 닫으면 진행 중인 작업이 중단됩니다.",
            confirm: "중단하고 닫기",
          }
        : null;
};

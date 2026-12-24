// 보관·삭제 확인 문구 (설계 6.5, DS "잃는 것을 모두 말한다")

export type WorkspaceLoss = { readonly uncommitted: number; readonly unpushed: number };

export type LossPrompt = {
  readonly title: string;
  readonly description: string;
  readonly confirm: string;
  readonly destructive: boolean;
};

// "커밋하지 않은 변경 2개 파일과, 원격에 올리지 않은 커밋 1개"
const lostParts = (loss: WorkspaceLoss, includeCommits: boolean): string | null => {
  const files = loss.uncommitted > 0 ? `커밋하지 않은 변경 ${loss.uncommitted}개 파일` : null;
  const commits = includeCommits && loss.unpushed > 0 ? `원격에 올리지 않은 커밋 ${loss.unpushed}개` : null;
  return files && commits ? `${files}과, ${commits}` : (files ?? commits);
};

const RUNNING_LINE = "Claude가 응답 중입니다. 계속하면 응답이 중단됩니다.";

// 폴더를 지우면 에디터의 저장하지 않은 내용도 사라짐 (git 변경에는 잡히지 않음)
const unsavedLine = (unsaved: number): string | null =>
  unsaved > 0 ? `저장하지 않은 파일 ${unsaved}개의 편집 내용이 사라집니다.` : null;

/**
 * 삭제 확인 (항상 묻고 위험 버튼)
 * @param running - 응답 중이면 멈춤도 함께 알림
 * @param keepsBranch - 만든 뒤 브랜치를 바꿔 브랜치는 지우지 않음 (커밋도 남음)
 * @param unsaved - 에디터에서 저장하지 않은 파일 수
 */
export const removePrompt = (
  name: string,
  loss: WorkspaceLoss,
  running: boolean,
  keepsBranch = false,
  unsaved = 0,
): LossPrompt => {
  const lost = lostParts(loss, !keepsBranch);
  return {
    title: `${name} 작업 공간을 삭제할까요?`,
    description: [
      lost
        ? `${lost}${lost.endsWith("파일") ? "이" : "가"} 사라집니다.`
        : keepsBranch
          ? "폴더를 지웁니다."
          : "폴더와 브랜치를 지웁니다.",
      unsavedLine(unsaved),
      keepsBranch ? "브랜치는 남습니다." : null,
      "대화 기록은 보관됨 목록에 남습니다.",
      running ? RUNNING_LINE : null,
    ]
      .filter(Boolean)
      .join(" "),
    confirm: "삭제",
    destructive: true,
  };
};

/**
 * 보관 확인: 잃는 것이 없고 응답 중도 아니면 묻지 않음 (null)
 * @param unsaved - 에디터에서 저장하지 않은 파일 수
 */
export const archivePrompt = (name: string, loss: WorkspaceLoss, running: boolean, unsaved = 0): LossPrompt | null => {
  const lost = lostParts(loss, false);
  return lost || running || unsaved > 0
    ? {
        title: `${name} 작업 공간을 보관할까요?`,
        description: [
          lost ? `${lost}이 사라집니다.` : null,
          unsavedLine(unsaved),
          "브랜치와 커밋, 대화 기록은 남고 보관됨 목록에서 다시 열 수 있습니다.",
          running ? RUNNING_LINE : null,
        ]
          .filter(Boolean)
          .join(" "),
        confirm: "보관",
        destructive: lost !== null || unsaved > 0,
      }
    : null;
};

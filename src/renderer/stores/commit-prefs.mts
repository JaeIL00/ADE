import type { RepoSettings } from "#shared/domain/workspace.mts";
import { saveRepoSettings, useRepoSettings } from "./repo-settings.mts";

type CommitPrefs = Pick<RepoSettings["commit"], "coAuthor" | "defaultAction">;

// 저장은 커밋 묶음 통째로 바꾸므로 지금 값(규칙)과 함께 보냄
const save = (patch: Partial<CommitPrefs>): Promise<void> =>
  saveRepoSettings({ commit: { ...useRepoSettings.getState().settings.commit, ...patch } });

type CommitPrefsStore = CommitPrefs & {
  // 바로 반영하고 저장소 설정에 저장 (다른 창은 repoSettings.changed로 맞춤)
  // 커밋 끝에 Claude Co-Authored-By 줄 (CM-07)
  readonly setCoAuthor: (coAuthor: boolean) => void;
  // 분할 버튼 기본 동작 (목업 08-06)
  readonly setDefaultAction: (action: CommitPrefs["defaultAction"]) => void;
};

const setCoAuthor = (coAuthor: boolean): void => void save({ coAuthor });
const setDefaultAction = (defaultAction: CommitPrefs["defaultAction"]): void => void save({ defaultAction });

/**
 * 커밋 방식 메뉴의 설정: 저장소 설정 commit에 저장 (목업 12-15)
 */
export const useCommitPrefs = <T,>(select: (prefs: CommitPrefsStore) => T): T =>
  useRepoSettings((state) =>
    select({
      coAuthor: state.settings.commit.coAuthor,
      defaultAction: state.settings.commit.defaultAction,
      setCoAuthor,
      setDefaultAction,
    }),
  );

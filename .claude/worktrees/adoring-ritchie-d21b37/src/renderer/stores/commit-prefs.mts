import { create } from "zustand";
import type { AppConfig } from "#shared/domain/config.mts";
import { hasAdeBridge } from "../lib/runtime.mts";

type CommitPrefs = Pick<AppConfig["commitMessage"], "coAuthor" | "defaultAction">;

// 설정 저장은 단락(commitMessage) 통째로 바꾸므로 지금 값(모델·규칙)을 읽어 함께 보냄
const save = async (patch: Partial<CommitPrefs>): Promise<void> => {
  const current = await window.ade.invoke("settings.get", {});
  current.ok &&
    (await window.ade.invoke("settings.update", {
      patch: { commitMessage: { ...current.value.commitMessage, ...patch } },
    }));
};

type CommitPrefsStore = CommitPrefs & {
  readonly load: (prefs: CommitPrefs) => void;
  // 바로 반영하고 설정에 저장 (다른 창은 settings.changed로 맞춤)
  // 커밋 끝에 Claude Co-Authored-By 줄 (CM-07)
  readonly setCoAuthor: (coAuthor: boolean) => void;
  // 분할 버튼 기본 동작 (목업 08-06)
  readonly setDefaultAction: (action: CommitPrefs["defaultAction"]) => void;
};

/**
 * 커밋 방식 메뉴의 설정: 앱 설정 commitMessage에 저장
 */
export const useCommitPrefs = create<CommitPrefsStore>()((set) => ({
  coAuthor: false,
  defaultAction: "commit",
  load: (prefs) => set(prefs),
  setCoAuthor: (coAuthor) => {
    set({ coAuthor });
    hasAdeBridge() && void save({ coAuthor });
  },
  setDefaultAction: (defaultAction) => {
    set({ defaultAction });
    hasAdeBridge() && void save({ defaultAction });
  },
}));

const prefsOf = (config: AppConfig): CommitPrefs => ({
  coAuthor: config.commitMessage.coAuthor,
  defaultAction: config.commitMessage.defaultAction,
});

/**
 * 설정 불러오기·변경 구독 시작
 * @returns 정리 함수
 */
export const startCommitPrefsSync = (): (() => void) => {
  const { load } = useCommitPrefs.getState();
  hasAdeBridge() &&
    void window.ade.invoke("settings.get", {}).then((result) => result.ok && load(prefsOf(result.value)));
  return hasAdeBridge()
    ? window.ade.onMainEvent((event) => {
        event.type === "settings.changed" && load(prefsOf(event.config));
      })
    : () => undefined;
};

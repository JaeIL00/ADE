import { create } from "zustand";
import { DEFAULT_REPO_SETTINGS, type RepoSettings, type RepoSettingsPatch } from "#shared/domain/workspace.mts";
import { hasAdeBridge } from "../lib/runtime.mts";
import { useWorkspacesStore } from "../features/workspaces/use-workspaces.mts";

type RepoSettingsState = {
  // 지금 창의 저장소 루트 (Git 저장소가 아니면 null — 기본값을 씀)
  readonly repo: string | null;
  readonly settings: RepoSettings;
};

// 저장소 설정 (목업 12-E): 커밋 규칙·Co-Authored-By·보호 브랜치·리뷰 스킬
export const useRepoSettings = create<RepoSettingsState>()(() => ({ repo: null, settings: DEFAULT_REPO_SETTINGS }));

/**
 * 저장소 설정 한 묶음 저장 (커밋 방식 메뉴 등): 바로 반영하고 저장, 다른 창은 repoSettings.changed로 맞춤
 * @param patch - 최상위 키 단위 (commit은 묶음 통째로)
 */
export const saveRepoSettings = async (patch: RepoSettingsPatch): Promise<void> => {
  const { repo, settings } = useRepoSettings.getState();
  useRepoSettings.setState({ settings: { ...settings, ...patch } as RepoSettings });
  const result = repo && hasAdeBridge() ? await window.ade.invoke("repoSettings.update", { repo, patch }) : null;
  result?.ok && useRepoSettings.getState().repo === repo && useRepoSettings.setState({ settings: result.value });
};

// 저장소 루트가 바뀌면 그 저장소 설정으로 (늦게 온 옛 저장소 응답은 버림)
const load = (repo: string | null): void => {
  useRepoSettings.setState({ repo, settings: DEFAULT_REPO_SETTINGS });
  repo &&
    hasAdeBridge() &&
    void window.ade
      .invoke("repoSettings.get", { repo })
      .then(
        (result) =>
          result.ok && useRepoSettings.getState().repo === repo && useRepoSettings.setState({ settings: result.value }),
      );
};

/**
 * 작업 공간 상태의 저장소를 따라 불러오기·변경 구독 시작 (앱 루트에서 한 번)
 * @returns 정리 함수
 */
export const startRepoSettingsSync = (): (() => void) => {
  load(useWorkspacesStore.getState().snapshot.repo);
  const offRepo = useWorkspacesStore.subscribe(
    (state, previous) => state.snapshot.repo !== previous.snapshot.repo && load(state.snapshot.repo),
  );
  const offEvent = hasAdeBridge()
    ? window.ade.onMainEvent((event) => {
        event.type === "repoSettings.changed" &&
          event.repo === useRepoSettings.getState().repo &&
          useRepoSettings.setState({ settings: event.settings });
      })
    : () => undefined;
  return () => {
    offRepo();
    offEvent();
  };
};

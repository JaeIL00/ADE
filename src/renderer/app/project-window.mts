import { useCallback, useEffect, useState } from "react";
import { PRIMARY_WORKSPACE_ID } from "#shared/domain/workspace.mts";
import type { RecentProjectItem } from "../features/start/RecentProjectList.tsx";
import { projectNameOf } from "../features/start/start-model.mts";

// 최근 프로젝트 목록과 불러온 시각 ("42분 전" 기준). reload는 다시 불러오기
export const useRecentProjects = (bridged: boolean) => {
  const [loaded, setLoaded] = useState<{ readonly recent: readonly RecentProjectItem[]; readonly at: number }>({
    recent: [],
    at: 0,
  });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const active = { value: true };
    bridged &&
      void window.ade
        .invoke("projects.recent", {})
        .then((result) => active.value && result.ok && setLoaded({ recent: result.value, at: Date.now() }));
    return () => {
      active.value = false;
    };
  }, [bridged, version]);
  const reload = useCallback(() => setVersion((current) => current + 1), []);
  // 창으로 돌아오면 다시 읽음: 터미널에서 git init·브랜치 전환을 하고 와도 행의 브랜치·"N분 전"이 낡은 채 남지 않게 (ML, macOS 앱 관례)
  useEffect(() => {
    const onFocus = (): void => setVersion((current) => current + 1);
    bridged && window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [bridged]);
  return { ...loaded, reload };
};

// 창을 열 때 받은 프로젝트 (새 창에서 열기: Main이 ?root= 로 전달)
export const initialRootOf = (): string | null => new URLSearchParams(window.location.search).get("root");

// 창 제목 (창 메뉴·Mission Control에서 창 구분): 문서(프로젝트) 이름만, 앱 이름은 넣지 않음 (HIG 창 제목)
// 프로젝트가 없는 시작 화면만 앱 이름
const APP_TITLE = "Claude ADE";
export const windowTitleOf = (root: string | null): string => (root ? projectNameOf(root) : APP_TITLE);

/**
 * 이 창의 프로젝트를 Main·창 제목·URL에 반영 (여러 창) — 저장소 폴더 작업 공간
 * URL의 ?root= 도 갱신해 새로고침하면 같은 프로젝트를 다시 엶
 */
export const useWindowProject = (root: string | null, bridged: boolean): void =>
  useEffect(() => {
    bridged && void window.ade.invoke("window.setProject", { root, workspaceId: PRIMARY_WORKSPACE_ID });
    document.title = windowTitleOf(root);
    const params = new URLSearchParams(window.location.search);
    root ? params.set("root", root) : params.delete("root");
    const query = params.toString();
    window.history.replaceState(null, "", query ? `?${query}` : window.location.pathname);
  }, [root, bridged]);

/**
 * 워크트리 작업 공간이 연 폴더를 Main에 알림 (창 제목·URL은 저장소 그대로)
 */
export const useWorkspaceProject = (root: string | null, workspaceId: string, bridged: boolean): void =>
  useEffect(() => {
    bridged && void window.ade.invoke("window.setProject", { root, workspaceId });
  }, [root, workspaceId, bridged]);

import type { QueryClient } from "@tanstack/react-query";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { FsChange, WorkspaceEvent } from "#shared/domain/fs-events.mts";

// 쿼리 키 (ARCH 10.2)
export const queryKeys = {
  fsList: (dir: ProjectPath) => ["fs", "list", dir] as const,
  fsListAll: ["fs", "list"] as const,
  gitStatus: ["git", "status"] as const,
  // Git 패널 행 줄 수: gitStatus 접두라 상태가 무효화될 때 함께 다시 읽음
  gitLineStat: ["git", "status", "lineStat"] as const,
  gitHunks: (path: ProjectPath) => ["git", "hunks", path] as const,
  gitHunksAll: ["git", "hunks"] as const,
  gitBlame: (path: ProjectPath) => ["git", "blame", path] as const,
  gitBlameAll: ["git", "blame"] as const,
  prLookup: ["pr", "lookup"] as const,
  // 마지막으로 PR을 확인한 결과 (조회 실패 시 이전 값 유지, 목업 16-08)
  prLastGood: ["pr", "lastGood"] as const,
  // 최근 커밋 (GT-10): HEAD·refs가 바뀔 때만 다시 읽음
  gitLog: ["git", "log"] as const,
  // 개수별 (더 보기): gitLog 접두로 함께 무효화
  gitLogOf: (count: number) => ["git", "log", count] as const,
  watcherStatus: ["watcher", "status"] as const,
  // 작업 진행 줄 (설계 4.9): 기준 브랜치 대비 앞섬·뒤짐 — HEAD·refs가 바뀔 때만
  shipInfo: ["git", "shipInfo"] as const,
  // 작업 프로세스 (목업 23-G): 파일 내용·HEAD가 바뀔 때마다 (작업 트리 지문)
  taskState: ["git", "taskState"] as const,
} as const;

// 변경 경로의 부모 폴더 ("src/a.ts" → "src", "a.ts" → "")
export const parentDirOf = (path: ProjectPath): ProjectPath =>
  (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "") as ProjectPath;

// 무효화할 폴더 목록 (중복 제거)
export const dirsToInvalidate = (changes: readonly FsChange[]): readonly ProjectPath[] => [
  ...new Set(changes.map((change) => parentDirOf(change.path))),
];

/**
 * Workspace 스트림 이벤트 → 쿼리 무효화 (폴링 금지, 스트림으로만)
 * 파일 내용 변경은 Git 상태도 바꾸므로 fs.changed에서도 git.status와 바뀐 파일 hunk·blame 무효화
 */
export const applyWorkspaceEvent = (queryClient: QueryClient, event: WorkspaceEvent): void => {
  switch (event.type) {
    case "fs.changed":
      dirsToInvalidate(event.changes).forEach(
        (dir) => void queryClient.invalidateQueries({ queryKey: queryKeys.fsList(dir) }),
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.gitStatus });
      void queryClient.invalidateQueries({ queryKey: queryKeys.taskState });
      // hunk(작업 트리 ↔ 인덱스)는 그 파일 내용에만 달려 있어 바뀐 파일만 (열린 다른 파일 diff는 다시 실행 안 함)
      event.changes.forEach(({ path }) => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.gitHunks(path), exact: true });
        void queryClient.invalidateQueries({ queryKey: queryKeys.gitBlame(path), exact: true });
      });
      return;
    // 무엇이 바뀌었는지 모름: 펼친 폴더 목록 전체와 Git 상태 (상태 조회는 Host가 동시 1개로 묶음)
    case "fs.rescan":
      void queryClient.invalidateQueries({ queryKey: queryKeys.fsListAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.gitStatus });
      void queryClient.invalidateQueries({ queryKey: queryKeys.gitHunksAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.gitBlameAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.gitLog });
      void queryClient.invalidateQueries({ queryKey: queryKeys.shipInfo });
      void queryClient.invalidateQueries({ queryKey: queryKeys.taskState });
      return;
    case "git.changed":
      void queryClient.invalidateQueries({ queryKey: queryKeys.gitStatus });
      // hunk(작업 트리 ↔ 인덱스)는 인덱스가 바뀔 때만
      event.index && void queryClient.invalidateQueries({ queryKey: queryKeys.gitHunksAll });
      // 작성자는 커밋 이력에 달려 있어 HEAD·refs가 바뀔 때만 (stage·unstage는 무관)
      event.head && void queryClient.invalidateQueries({ queryKey: queryKeys.gitBlameAll });
      // 브랜치 전환·푸시로 PR이 바뀔 수 있음 (파일 편집·stage는 무관)
      event.head && void queryClient.invalidateQueries({ queryKey: queryKeys.prLookup });
      // 커밋·풀·브랜치 전환으로 이력이 바뀜 (stage는 무관)
      event.head && void queryClient.invalidateQueries({ queryKey: queryKeys.gitLog });
      event.head && void queryClient.invalidateQueries({ queryKey: queryKeys.shipInfo });
      event.head && void queryClient.invalidateQueries({ queryKey: queryKeys.taskState });
      return;
    // 모드는 이벤트에 다 들어 있으므로 다시 조회하지 않고 바로 반영
    case "watcher.mode":
      queryClient.setQueryData(queryKeys.watcherStatus, {
        mode: event.mode,
        ...(event.reason ? { reason: event.reason } : {}),
      });
      return;
    default:
      return;
  }
};

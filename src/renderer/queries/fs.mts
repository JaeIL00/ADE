import { type UseQueryResult, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo } from "react";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { WatcherStatus, WorkspaceEvent } from "#shared/domain/fs-events.mts";
import type { TreeEntry } from "#shared/domain/fs.mts";
import { type GitLogEntry, type GitStatus, type Hunk, RECENT_COMMITS } from "#shared/domain/git.mts";
import type { PrLookup } from "#shared/domain/pr.mts";
import type { WorkspaceCommands } from "#shared/ipc/workspace.contract.mts";
import type { HostClient } from "../ipc/host-client.mts";
import { hasAdeBridge } from "../lib/runtime.mts";
import { applyWorkspaceEvent, queryKeys } from "./workspace-events.mts";

export type WorkspaceClient = HostClient<WorkspaceCommands, WorkspaceEvent>;

// IpcResult 실패를 쿼리 오류로 (원인 문구 유지)
const unwrap = async <T,>(
  result: Promise<{ ok: true; value: T } | { ok: false; error: { message: string } }>,
): Promise<T> => {
  const settled = await result;
  return settled.ok ? settled.value : Promise.reject(new Error(settled.error.message));
};

// 폴더 목록 결과: 항목 + 읽지 못한 폴더의 원인 (목업 03-10 — 실패한 폴더가 "불러오는 중"으로 영원히 남지 않게)
export type DirListings = {
  readonly entries: ReadonlyMap<ProjectPath, readonly TreeEntry[]>;
  readonly errors: ReadonlyMap<ProjectPath, string>;
};

/**
 * 루트와 펼친 폴더의 fs.list (폴더를 펼칠 때만 요청, FM-01)
 * @returns 폴더 → 항목 (아직 없으면 키 없음), 폴더 → 실패 원인
 */
export const useDirEntries = (client: WorkspaceClient, expanded: ReadonlySet<ProjectPath>): DirListings => {
  const dirs = useMemo(() => ["" as ProjectPath, ...expanded], [expanded]);
  // 결과 합치기는 combine으로: 조회 결과가 바뀔 때만 새 Map (combine 없이 받으면 다시 그릴 때마다 새 배열이라 트리를 매번 다시 펼침)
  const combine = useCallback(
    (results: readonly UseQueryResult<readonly TreeEntry[]>[]): DirListings => ({
      entries: new Map(
        results.flatMap((result, index) => {
          const dir = dirs[index];
          return result.data && dir !== undefined ? [[dir, result.data] as const] : [];
        }),
      ),
      errors: new Map(
        results.flatMap((result, index) => {
          const dir = dirs[index];
          return result.error && !result.data && dir !== undefined ? [[dir, result.error.message] as const] : [];
        }),
      ),
    }),
    [dirs],
  );
  return useQueries({
    queries: dirs.map((dir) => ({
      queryKey: queryKeys.fsList(dir),
      queryFn: (): Promise<readonly TreeEntry[]> => unwrap(client.request("fs.list", { dir })),
      staleTime: Infinity,
      // 권한 없음 같은 실패는 다시 해도 같음: 한 번만 (기본 3회 재시도 동안 "불러오는 중"이 길어짐)
      retry: false,
    })),
    combine,
  });
};

// Git 상태 (저장소가 아니면 files 빈 목록)
export const useGitStatus = (client: WorkspaceClient) =>
  useQuery({
    queryKey: queryKeys.gitStatus,
    queryFn: async () => {
      const status = await unwrap(client.request("git.status", {}));
      return "notRepo" in status ? null : status;
    },
    staleTime: Infinity,
  });

// 지금 Git 상태를 캐시에서만 읽음 (작업 공간이 늘 조회해 두는 값 — 읽는 곳마다 조회를 새로 일으키지 않게)
export const useCachedGitStatus = () => useQuery<GitStatus | null>({ queryKey: queryKeys.gitStatus, enabled: false });

// 경로 → 추가·삭제 줄 수 (Git 패널 행)
export type LineStats = ReadonlyMap<string, { readonly added: number; readonly deleted: number }>;
const NO_LINE_STATS: { readonly staged: LineStats; readonly changes: LineStats } = {
  staged: new Map(),
  changes: new Map(),
};
const statMap = (entries: readonly { readonly path: string; readonly added: number; readonly deleted: number }[]) =>
  new Map(entries.map(({ path, added, deleted }) => [path, { added, deleted }]));

// Git 패널 행 줄 수 (Staged·Changes 따로): 실패하면 줄 수 없이 표시
export const useGitLineStat = (client: WorkspaceClient) =>
  useQuery({
    queryKey: queryKeys.gitLineStat,
    queryFn: async () => {
      const result = await client.request("git.lineStat", {});
      return result.ok
        ? { staged: statMap(result.value.staged), changes: statMap(result.value.changes) }
        : NO_LINE_STATS;
    },
    staleTime: Infinity,
    // 다시 읽는 동안 줄 수가 사라졌다 나타나 행이 깜빡이지 않게
    placeholderData: (previous) => previous,
  }).data ?? NO_LINE_STATS;

// 최근 커밋 (GT-10): 저장소가 아니거나 실패하면 빈 목록
const NO_COMMITS: readonly GitLogEntry[] = [];
export const useGitLog = (client: WorkspaceClient, enabled: boolean, count = RECENT_COMMITS): readonly GitLogEntry[] =>
  useQuery({
    queryKey: queryKeys.gitLogOf(count),
    queryFn: async () => {
      const result = await client.request("git.log", { count });
      return result.ok ? result.value : NO_COMMITS;
    },
    enabled,
    staleTime: Infinity,
    // 더 보기를 누르는 동안 목록이 비었다 다시 차지 않게 이전 목록 유지
    placeholderData: (previous) => previous,
  }).data ?? NO_COMMITS;

// 저장된 파일의 작업 트리 ↔ 인덱스 hunk (거터 GT-13). 저장소가 아니거나 실패하면 표시 없음
const NO_HUNKS: readonly Hunk[] = [];
export const useGitHunks = (client: WorkspaceClient, path: ProjectPath): readonly Hunk[] =>
  useQuery({
    queryKey: queryKeys.gitHunks(path),
    queryFn: async () => {
      const result = await client.request("git.hunks", { path });
      return result.ok ? result.value : NO_HUNKS;
    },
    staleTime: Infinity,
  }).data ?? NO_HUNKS;

// 저장된 파일의 줄별 마지막 커밋 작성자 (상태 바). 대상이 없거나 실패하면 빈 목록
const NO_BLAME: readonly (string | null)[] = [];
export const useGitBlame = (client: WorkspaceClient, path: ProjectPath | null): readonly (string | null)[] =>
  useQuery({
    queryKey: queryKeys.gitBlame(path ?? ("" as ProjectPath)),
    queryFn: async () => {
      const result = path === null ? null : await client.request("git.blame", { path });
      return result?.ok ? result.value : NO_BLAME;
    },
    enabled: path !== null,
    staleTime: Infinity,
  }).data ?? NO_BLAME;

// PR 상태 주기 조회 간격
export const PR_POLL_MS = 60_000;

/**
 * 기준 브랜치 대비 앞섬·뒤짐 (작업 진행 줄)
 * @param base - 작업 공간의 기준 브랜치 (없으면 원격 기본 브랜치)
 */
export const useShipInfo = (client: WorkspaceClient, base: string | null, enabled: boolean) =>
  useQuery({
    queryKey: [...queryKeys.shipInfo, base],
    queryFn: () => unwrap(client.request("git.shipInfo", { base })),
    enabled,
    staleTime: Infinity,
    placeholderData: (previous) => previous,
  }).data ?? null;

// 작업 프로세스 git 사실 (목업 23-G): 작업 트리 지문·바뀐 파일·scripts
// settled: 다시 읽는 중이 아님 (이전 값으로 판단하면 안 되는 자동 동작용)
export const useTaskGitState = (client: WorkspaceClient, base: string | null, enabled: boolean) => {
  const query = useQuery({
    queryKey: [...queryKeys.taskState, base],
    queryFn: () => unwrap(client.request("git.taskState", { base })),
    enabled,
    staleTime: Infinity,
    placeholderData: (previous) => previous,
  });
  return { facts: query.data ?? null, settled: !query.isFetching && !query.isPlaceholderData };
};

// 병합 뒤 감시 (R3): 기준 브랜치의 되돌림 커밋 제목, 감시 중에만 10분마다
export const useRevertSubjects = (client: WorkspaceClient, base: string | null, since: number | null) =>
  useQuery({
    queryKey: ["git", "reverts", base, since],
    queryFn: () => unwrap(client.request("git.reverts", { base: base ?? "", since: since ?? 0 })),
    enabled: base !== null && since !== null,
    staleTime: 10 * 60 * 1000,
    refetchInterval: 10 * 60 * 1000,
  }).data?.subjects ?? null;

// 마지막으로 PR을 확인한 결과·시각·브랜치 (목업 16-08: 일시적 조회 실패에도 PR 카드를 유지)
export type PrLastGood = {
  readonly lookup: Extract<PrLookup, { status: "found" }>;
  readonly at: number;
  readonly head: string;
};

/**
 * 현재 브랜치 PR (읽기 전용, Gitea 도메인은 조회 시점 설정)
 * @param head - 지금 브랜치 (찾은 PR을 어느 브랜치에서 확인했는지 함께 기억)
 */
export const usePrLookup = (client: WorkspaceClient, head: string | null, enabled = true) => {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: queryKeys.prLookup,
    enabled,
    // PR 상태 주기 조회 (설계 4.9): 검사·병합은 원격에서만 바뀌어 감시 이벤트가 없음. 앱으로 돌아올 때도
    refetchInterval: PR_POLL_MS,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<PrLookup> => {
      const config = hasAdeBridge() ? await window.ade.invoke("settings.get", {}) : null;
      const giteaDomains = config?.ok ? config.value.gitea.domains : [];
      const result = await unwrap(client.request("pr.lookup", { giteaDomains }, { timeoutMs: null }));
      // 찾았으면 기억, PR이 없으면 잊음 (실패는 그대로 두어 이전 값을 보일 수 있게)
      result.status === "found" &&
        head !== null &&
        queryClient.setQueryData<PrLastGood>(queryKeys.prLastGood, { lookup: result, at: Date.now(), head });
      result.status === "none" && queryClient.setQueryData<PrLastGood | null>(queryKeys.prLastGood, null);
      return result;
    },
    staleTime: Infinity,
  });
};

// 지금 브랜치에서 마지막으로 확인한 PR (다른 브랜치의 기억이면 없음)
export const usePrLastGood = (head: string | null): PrLastGood | null => {
  const lastGood =
    useQuery({
      queryKey: queryKeys.prLastGood,
      queryFn: (): PrLastGood | null => null,
      enabled: false,
      staleTime: Infinity,
    }).data ?? null;
  return lastGood && lastGood.head === head ? lastGood : null;
};

// 파일 감시 상태 (열기 중 전환은 작업 화면 마운트 전이라 조회로 받고, 이후는 watcher.mode 이벤트로 갱신)
export const useWatcherStatus = (client: WorkspaceClient): WatcherStatus | undefined =>
  useQuery({
    queryKey: queryKeys.watcherStatus,
    queryFn: () => unwrap(client.request("watcher.status", {})),
    staleTime: Infinity,
  }).data;

/**
 * 파일 감시 다시 시작 (폴링에서 네이티브로 복구 시도)
 * @returns 다시 시작한 뒤 상태, 요청 실패면 null
 */
export const useWatcherRestart = (client: WorkspaceClient): (() => Promise<WatcherStatus | null>) => {
  const queryClient = useQueryClient();
  return useCallback(async () => {
    const result = await client.request("watcher.restart", {}, { timeoutMs: null });
    result.ok && queryClient.setQueryData(queryKeys.watcherStatus, result.value);
    return result.ok ? result.value : null;
  }, [client, queryClient]);
};

// Workspace 스트림 이벤트 → 쿼리 무효화 (ARCH 10.2)
export const useWorkspaceEvents = (client: WorkspaceClient): void => {
  const queryClient = useQueryClient();
  useEffect(() => client.onEvent((event) => applyWorkspaceEvent(queryClient, event)), [client, queryClient]);
};

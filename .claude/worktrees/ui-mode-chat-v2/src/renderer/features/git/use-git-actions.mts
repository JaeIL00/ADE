import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { IpcError } from "#shared/ipc/rpc.mts";
import type { WorkspaceClient } from "../../queries/fs.mts";
import { queryKeys } from "../../queries/workspace-events.mts";

export type GitNotice = {
  readonly kind: "commit" | "push" | "pull" | "stage" | "unstage" | "discard";
  readonly error: IpcError;
};

type ChangeResult = { readonly ok: true } | { readonly ok: false; readonly error: IpcError };

/**
 * Git 쓰기 동작 (GT-04·06·07): 실패는 패널 안내로, upstream 없음은 확인 시트로
 * @param onCommitted - 커밋 성공 (토스트 "커밋함 · a1b2c3d")
 */
export const useGitActions = (
  client: WorkspaceClient,
  // push: 커밋만 했을 때 토스트의 [푸시] 바로가기 (목업 08-07)
  onCommitted: (shortHash: string, pushed: boolean, push?: () => void) => void,
  onPushed: () => void,
  onPulled: (updated: boolean) => void,
) => {
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<GitNotice | null>(null);
  const [needUpstream, setNeedUpstream] = useState(false);
  const [busy, setBusy] = useState<"commit" | "push" | "pull" | null>(null);

  // 감시 이벤트보다 먼저 목록을 맞춤 (체감 속도)
  const refresh = useCallback(
    () => void queryClient.invalidateQueries({ queryKey: queryKeys.gitStatus }),
    [queryClient],
  );

  // 실패만 안내로 (성공은 목록 갱신이 곧 결과). 실패했으면 false
  const settle = useCallback(
    (kind: GitNotice["kind"], result: ChangeResult | false): boolean => {
      result && !result.ok && setNotice({ kind, error: result.error });
      refresh();
      return !result || result.ok;
    },
    [refresh],
  );

  const stage = useCallback(
    async (paths: readonly ProjectPath[]) =>
      settle("stage", paths.length > 0 && (await client.request("git.stage", { paths: [...paths] }))),
    [client, settle],
  );
  const unstage = useCallback(
    async (paths: readonly ProjectPath[]) =>
      settle("unstage", paths.length > 0 && (await client.request("git.unstage", { paths: [...paths] }))),
    [client, settle],
  );
  const discard = useCallback(
    async (paths: readonly ProjectPath[], staged = false) =>
      // 제한 시간 뒤 자동 재시도하지 않음 (비멱등, M1-02 규칙)
      settle("discard", paths.length > 0 && (await client.request("git.discard", { paths: [...paths], staged }))),
    [client, settle],
  );

  // 커밋 & 푸시의 푸시 (토스트는 커밋 쪽에서 함께)
  const pushOnly = useCallback(
    async (setUpstream = false): Promise<boolean> => {
      setBusy("push");
      const result = await client.request("git.push", { setUpstream }, { timeoutMs: null });
      setBusy(null);
      const noUpstream = !result.ok && result.error.code === "GIT_NO_UPSTREAM";
      setNeedUpstream(noUpstream);
      setNotice(result.ok || noUpstream ? null : { kind: "push", error: result.error });
      refresh();
      return result.ok;
    },
    [client, refresh],
  );

  // 단독 푸시: 성공하면 알림
  const push = useCallback(
    async (setUpstream = false): Promise<boolean> => {
      const pushed = await pushOnly(setUpstream);
      pushed && onPushed();
      return pushed;
    },
    [onPushed, pushOnly],
  );

  // pull (GT-08): fast-forward만, 네트워크라 제한 시간 없음
  const pull = useCallback(async (): Promise<boolean> => {
    setBusy("pull");
    const result = await client.request("git.pull", {}, { timeoutMs: null });
    setBusy(null);
    setNotice(result.ok ? null : { kind: "pull", error: result.error });
    refresh();
    result.ok && onPulled(result.value.updated);
    return result.ok;
  }, [client, onPulled, refresh]);

  // 커밋(+ 푸시): 단계별 결과 — 커밋·푸시·PR 한 번에(목업 16-12)는 푸시까지 성공해야 PR로 넘어감
  const commitSteps = useCallback(
    async (message: string, andPush: boolean): Promise<{ readonly committed: boolean; readonly pushed: boolean }> => {
      setBusy("commit");
      // hook이 오래 걸릴 수 있어 제한 시간 없음 (M1-02 규칙)
      const result = await client.request("git.commit", { message, amend: false }, { timeoutMs: null });
      setBusy(null);
      setNotice(result.ok ? null : { kind: "commit", error: result.error });
      refresh();
      const pushed = result.ok && andPush ? await pushOnly() : false;
      // [푸시] 바로가기는 커밋만 했을 때만: 커밋 & 푸시에서 푸시가 실패했으면 게시 시트·실패 배너가 할 일을 말함
      // (예전엔 "브랜치를 게시할까요?" 시트 위에 다시 실패할 [푸시] 토스트가 겹쳐 떴음)
      result.ok && onCommitted(result.value.hash.slice(0, 7), pushed, andPush ? undefined : () => void push());
      return { committed: result.ok, pushed };
    },
    [client, onCommitted, push, pushOnly, refresh],
  );
  const commit = useCallback(
    async (message: string, andPush: boolean): Promise<boolean> => (await commitSteps(message, andPush)).committed,
    [commitSteps],
  );

  const init = useCallback(async () => {
    await client.request("git.init", {});
    refresh();
  }, [client, refresh]);

  return {
    stage,
    unstage,
    commitSteps,
    discard,
    commit,
    push,
    pull,
    // PR 요청 전 푸시 (upstream 없으면 설정, M4-10)
    pushOnly,
    init,
    notice,
    dismissNotice: () => setNotice(null),
    needUpstream,
    cancelUpstream: () => setNeedUpstream(false),
    busy,
  };
};

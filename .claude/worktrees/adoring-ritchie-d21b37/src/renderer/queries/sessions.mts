import { useQuery, useQueryClient } from "@tanstack/react-query";
import { failureMessage } from "../lib/error-text.mts";
import { useCallback, useEffect } from "react";
import type { SessionMetaPatch } from "#shared/domain/session.mts";
import { withSessionMeta } from "#shared/domain/session.mts";
import type { AgentClient } from "../features/chat/use-chat-controller.mts";
import { hasAdeBridge } from "../lib/runtime.mts";

export const sessionsKey = (cwd: string) => ["sessions", cwd] as const;

/**
 * 대화 목록 (M3-03): SDK 목록(Agent Host) + 부가 정보(Main sessions.json)
 */
export const useSessions = (client: AgentClient | null, cwd: string) => {
  const queryClient = useQueryClient();
  // 턴이 끝나면 JSONL이 바뀌므로 다시 읽음 (새 대화·수정 시각)
  useEffect(
    () =>
      client?.onEvent((event) => {
        // 바깥(터미널 claude --resume 등)에서 기록이 바뀌어도 (목업 10-12: 수정 시각·순서)
        (event.type === "turn.end" || event.type === "sessions.changed") &&
          void queryClient.invalidateQueries({ queryKey: sessionsKey(cwd) });
      }),
    [client, cwd, queryClient],
  );
  return useQuery({
    queryKey: sessionsKey(cwd),
    enabled: client !== null,
    queryFn: async () => {
      const [list, meta] = await Promise.all([
        client?.request("sessions.list", { cwd }),
        hasAdeBridge() ? window.ade.invoke("sessions.meta", {}) : null,
      ]);
      return list?.ok ? withSessionMeta(list.value, meta?.ok ? meta.value : {}) : Promise.reject(list?.error);
    },
  });
};

// 부가 정보 변경 후 목록 다시 읽기
export const useUpdateSessionMeta = (cwd: string, onError: (message: string) => void) => {
  const queryClient = useQueryClient();
  return useCallback(
    async (sessionId: string, patch: SessionMetaPatch): Promise<boolean> => {
      const result = hasAdeBridge() ? await window.ade.invoke("sessions.updateMeta", { sessionId, patch }) : null;
      result && !result.ok && onError(failureMessage("대화 정보를 바꾸지 못했습니다.", result.error));
      await queryClient.invalidateQueries({ queryKey: sessionsKey(cwd) });
      return result?.ok ?? false;
    },
    [cwd, onError, queryClient],
  );
};

/**
 * 대화 복제해서 분기 (SS-06, 목업 10-04): 제목은 "원래 제목 (분기)", 목록을 다시 읽음
 * @returns 새 세션 id (실패하면 오류 안내 후 null)
 */
export const useForkSession = (client: AgentClient | null, cwd: string, onError: (message: string) => void) => {
  const queryClient = useQueryClient();
  return useCallback(
    async (item: { readonly sessionId: string; readonly title: string }): Promise<string | null> => {
      const result = await client?.request("sessions.fork", {
        cwd,
        sessionId: item.sessionId,
        title: `${item.title} (분기)`,
      });
      result && !result.ok && onError(failureMessage("대화를 분기하지 못했습니다.", result.error));
      await queryClient.invalidateQueries({ queryKey: sessionsKey(cwd) });
      return result?.ok ? result.value.sessionId : null;
    },
    [client, cwd, onError, queryClient],
  );
};

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { createSessionChangeGate } from "../features/chat/session-change.mts";
import type { AgentClient } from "../features/chat/use-chat-controller.mts";

const skillsKey = (cwd: string) => ["skills", cwd] as const;

/**
 * 스킬 팔레트 목록 (M3-05): 세션 전에는 폴더 스캔, 세션이 뜨면 SDK 명령과 합쳐 다시 읽음
 * session.init은 턴마다 오므로 세션이 바뀔 때만 다시 읽음
 */
export const useSkills = (client: AgentClient | null, cwd: string) => {
  const queryClient = useQueryClient();
  useEffect(() => {
    const sessionChanged = createSessionChangeGate();
    return client?.onEvent((event) => {
      sessionChanged(event) && void queryClient.invalidateQueries({ queryKey: skillsKey(cwd) });
    });
  }, [client, cwd, queryClient]);
  const query = useQuery({
    queryKey: skillsKey(cwd),
    enabled: client !== null,
    queryFn: async () => {
      const result = await client?.request("skills.list", { cwd });
      return result?.ok ? result.value : [];
    },
  });
  return query.data ?? [];
};

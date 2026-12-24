import { type SdkSessionInfo, type SessionSummary, sortByRecent, toSessionSummary } from "#shared/domain/session.mts";
import { type IpcResult, ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";

// SDK 세션 조회 함수 중 쓰는 부분 (테스트에서 대체 가능)
export type SessionsSdk = {
  readonly listSessions: (options: { dir: string }) => Promise<readonly SdkSessionInfo[]>;
  readonly getSessionInfo: (sessionId: string, options: { dir: string }) => Promise<SdkSessionInfo | undefined>;
  readonly getSessionMessages: (sessionId: string, options: { dir: string }) => Promise<readonly StoredMessage[]>;
  readonly forkSession: (
    sessionId: string,
    options: { dir: string; title: string },
  ) => Promise<{ readonly sessionId: string }>;
};

// JSONL에 저장된 메시지 (SDK SessionMessage)
export type StoredMessage = {
  readonly type: "user" | "assistant" | "system";
  readonly uuid: string;
  readonly session_id: string;
  readonly message: unknown;
  readonly parent_tool_use_id: string | null;
};

/**
 * 대화 목록 서비스 (M3-01, 16장 D1): SDK가 ~/.claude/projects의 JSONL을 읽음
 * @param sdk - listSessions·getSessionInfo·getSessionMessages
 */
export const createSessionsService = (sdk: SessionsSdk) => ({
  list: async (cwd: string): Promise<readonly SessionSummary[]> =>
    sortByRecent((await sdk.listSessions({ dir: cwd })).map(toSessionSummary)),
  info: async (cwd: string, sessionId: string): Promise<SessionSummary | null> => {
    const info = await sdk.getSessionInfo(sessionId, { dir: cwd });
    return info ? toSessionSummary(info) : null;
  },
  messages: (cwd: string, sessionId: string): Promise<readonly StoredMessage[]> =>
    sdk.getSessionMessages(sessionId, { dir: cwd }),
  // 복제해서 분기 (SS-06): 실패(원본 없음 등)는 오류 문구로
  fork: (cwd: string, sessionId: string, title: string): Promise<IpcResult<{ readonly sessionId: string }>> =>
    sdk.forkSession(sessionId, { dir: cwd, title }).then(
      (result) => ok({ sessionId: result.sessionId }),
      (error: unknown) =>
        err(
          ipcError(
            "HANDLER_FAILED",
            `대화를 분기하지 못했습니다. ${error instanceof Error ? error.message : ""}`.trim(),
          ),
        ),
    ),
});

export type SessionsService = ReturnType<typeof createSessionsService>;

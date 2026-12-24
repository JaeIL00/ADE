import { type SdkSessionInfo, type SessionSummary, sortByRecent, toSessionSummary } from "#shared/domain/session.mts";
import { type IpcResult, ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import { createLru } from "#shared/lru.mts";

// SDK 세션 조회 함수 중 쓰는 부분 (테스트에서 대체 가능)
export type SessionsSdk = {
  readonly listSessions: (options: { dir: string }) => Promise<readonly SdkSessionInfo[]>;
  readonly getSessionInfo: (sessionId: string, options: { dir: string }) => Promise<SdkSessionInfo | undefined>;
  readonly getSessionMessages: (sessionId: string, options: { dir: string }) => Promise<readonly StoredMessage[]>;
  readonly forkSession: (
    sessionId: string,
    options: { dir: string; title: string; upToMessageId?: string },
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

type SessionsOptions = {
  // 그 대화 기록 파일의 "수정 시각:크기" (모르면 null → 캐시하지 않음)
  readonly stamp?: (cwd: string, sessionId: string) => Promise<string | null>;
};

// 최근에 읽은 대화 기록 (이어 열기·이전 대화 더 불러오기·프롬프트 이동이 같은 기록을 연달아 읽음)
const MESSAGES_CACHE_LIMIT = 2;

/**
 * 대화 목록 서비스 (M3-01, 16장 D1): SDK가 ~/.claude/projects의 JSONL을 읽음
 * 기록 메시지는 파일이 그대로면(수정 시각·크기) 다시 파싱하지 않음 (14MB면 회당 0.2~0.4초 Host 정지)
 * @param sdk - listSessions·getSessionInfo·getSessionMessages
 */
export const createSessionsService = (sdk: SessionsSdk, { stamp }: SessionsOptions = {}) => {
  const cache = createLru<string, { readonly stamp: string; readonly messages: readonly StoredMessage[] }>(
    MESSAGES_CACHE_LIMIT,
  );
  const messages = async (cwd: string, sessionId: string): Promise<readonly StoredMessage[]> => {
    const key = `${cwd}\u0000${sessionId}`;
    const current = (await stamp?.(cwd, sessionId)) ?? null;
    const hit = current !== null ? cache.get(key) : undefined;
    const fresh = hit?.stamp === current ? null : await sdk.getSessionMessages(sessionId, { dir: cwd });
    fresh && current !== null && cache.set(key, { stamp: current, messages: fresh });
    return fresh ?? hit?.messages ?? [];
  };
  return {
    list: async (cwd: string): Promise<readonly SessionSummary[]> =>
      sortByRecent((await sdk.listSessions({ dir: cwd })).map(toSessionSummary)),
    info: async (cwd: string, sessionId: string): Promise<SessionSummary | null> => {
      const info = await sdk.getSessionInfo(sessionId, { dir: cwd });
      return info ? toSessionSummary(info) : null;
    },
    messages,
    // 복제해서 분기 (SS-06): 실패(원본 없음 등)는 오류 문구로
    // upToMessageId: 그 메시지까지만 (새 작업 공간으로 분기, 설계 6.6)
    fork: (
      cwd: string,
      sessionId: string,
      title: string,
      upToMessageId?: string,
    ): Promise<IpcResult<{ readonly sessionId: string }>> =>
      sdk.forkSession(sessionId, { dir: cwd, title, ...(upToMessageId ? { upToMessageId } : {}) }).then(
        (result) => ok({ sessionId: result.sessionId }),
        (error: unknown) =>
          err(
            ipcError(
              "HANDLER_FAILED",
              `대화를 분기하지 못했습니다. ${error instanceof Error ? error.message : ""}`.trim(),
            ),
          ),
      ),
  };
};

export type SessionsService = ReturnType<typeof createSessionsService>;

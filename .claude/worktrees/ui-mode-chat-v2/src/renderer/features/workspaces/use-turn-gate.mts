import { useCallback, useEffect } from "react";
import type { StoreApi } from "zustand";
import { onScopeEvent } from "../../ipc/main-events.mts";
import { createChatScoped, useChatScope } from "../../stores/scope.mts";
import type { Attachment } from "#shared/domain/attachment.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { useChatStore } from "../../stores/chat.mts";
import { useWorkspacesStore } from "./use-workspaces.mts";
import { isMultiWorkspace } from "./workspace-model.mts";

// 차례를 기다리는 메시지 (설계 8.1): 한도가 차면 보내지 않고 들고 있다가 차례가 오면 보낸 순서대로 보냄
type Pending = { readonly text: string; readonly attachments: readonly Attachment[] };
type TurnQueue = { readonly pending: readonly Pending[] };

export const useTurnQueue = createChatScoped<TurnQueue>(() => ({ pending: [] }));

type Send = (text: string, attachments?: readonly Attachment[]) => Promise<void>;

// 들고 있던 메시지를 비우고 차례대로 보냄 (앞 메시지가 시작된 뒤 다음 메시지)
const flush = async (queue: StoreApi<TurnQueue>, send: Send): Promise<void> => {
  const pending = queue.getState().pending;
  queue.setState({ pending: [] });
  await pending.reduce<Promise<void>>(
    (previous, message) => previous.then(() => send(message.text, message.attachments)),
    Promise.resolve(),
  );
};

/**
 * 한도를 거쳐 보내기 (순수 로직: 훅 밖에서 시험)
 * @param direct - 한도를 건너뛰는지 (작업 공간 하나·응답 중·빈 글)
 * @param requestTurn - 차례 요청, 받았으면 true
 */
export const gatedSendWith =
  (deps: {
    readonly queue: StoreApi<TurnQueue>;
    readonly send: Send;
    readonly direct: (text: string) => boolean;
    readonly requestTurn: () => Promise<boolean>;
  }) =>
  async (text: string, attachments: readonly Attachment[] = []): Promise<void> => {
    // 이미 기다리는 중이면 차례를 다시 묻지 않고 뒤에 붙임 (덮어쓰면 앞 메시지를 잃음)
    const waiting = deps.queue.getState().pending.length > 0;
    const granted = !waiting && (deps.direct(text) || (await deps.requestTurn()));
    granted
      ? await deps.send(text, attachments)
      : deps.queue.setState((state) => ({ pending: [...state.pending, { text, attachments }] }));
  };

/**
 * 동시 응답 한도를 거쳐 보내기 (작업 공간이 하나거나 이미 응답 중이면 바로)
 * @returns 보내기 · [지금 시작] · 취소
 */
export const useTurnGate = (send: Send) => {
  // 차례는 대화 탭마다 (동시 응답 한도는 탭 단위)
  const scope = useChatScope();
  const turnQueueApi = useTurnQueue.useApi();
  const chatApi = useChatStore.useApi();
  // 이 작업 공간 차례가 오면 들고 있던 메시지를 보냄
  useEffect(
    () =>
      hasAdeBridge()
        ? onScopeEvent(scope, (event) => {
            event.type === "workspaces.turnGranted" && event.id === scope.id && void flush(turnQueueApi, send);
          })
        : undefined,
    [send, turnQueueApi, scope],
  );
  const gatedSend = useCallback(
    (text: string, attachments: readonly Attachment[] = []): Promise<void> =>
      gatedSendWith({
        queue: turnQueueApi,
        send,
        direct: (message) =>
          !hasAdeBridge() ||
          !isMultiWorkspace(useWorkspacesStore.getState().snapshot) ||
          chatApi.getState().running ||
          message.trim() === "",
        requestTurn: async () => {
          const turn = await window.ade.invoke("workspaces.requestTurn", { force: false, workspaceId: scope.id });
          return !turn.ok || turn.value.granted;
        },
      })(text, attachments),
    [send, turnQueueApi, chatApi, scope],
  );
  // [지금 시작]: 한도를 무시하고 보냄
  const startNow = useCallback(async (): Promise<void> => {
    const has = turnQueueApi.getState().pending.length > 0;
    has &&
      hasAdeBridge() &&
      (await window.ade.invoke("workspaces.requestTurn", { force: true, workspaceId: scope.id }));
    await flush(turnQueueApi, send);
  }, [send, turnQueueApi, scope]);
  const cancel = useCallback((): void => {
    turnQueueApi.setState({ pending: [] });
    hasAdeBridge() && void window.ade.invoke("workspaces.cancelTurn", { workspaceId: scope.id });
  }, [turnQueueApi, scope]);
  return { gatedSend, startNow, cancel };
};

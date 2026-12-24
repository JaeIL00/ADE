import { useQueryClient } from "@tanstack/react-query";
import { onChatEvent, onScopeEvent } from "../../ipc/main-events.mts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { failureMessage } from "../../lib/error-text.mts";
import type { AgentEvent, ApprovalDecision, ChatConfig } from "#shared/domain/agent.mts";
import { type Attachment, resendable, toSentAttachment, toUserMessage } from "#shared/domain/attachment.mts";
import type { RequestId, TurnId } from "#shared/domain/brand.mts";
import type { QuestionAnswer } from "#shared/domain/question.mts";
import type { ContextBreakdown } from "#shared/domain/usage.mts";
import type { AgentCommands } from "#shared/ipc/agent.contract.mts";
import type { IpcResult } from "#shared/ipc/rpc.mts";
import type { HostClient } from "../../ipc/host-client.mts";
import { createDeltaBatcher } from "../../ipc/delta-batcher.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { usePlanStart } from "../../stores/chat-actions.mts";
import { type QueuedMessage, useChatStore } from "../../stores/chat.mts";
import { useChatScope } from "../../stores/scope.mts";
import { requestComposerRestore, requestComposerReturn } from "../../stores/composer-focus.mts";
import { useRsshTarget } from "../../stores/rssh-target.mts";
import { type RsshHost, rsshSystemPrompt } from "#shared/domain/rssh.mts";
import { holdMessage, linkRssh, releaseRssh, resendOnConnect } from "../rssh/rssh-link.mts";
import type { SessionListItem } from "#shared/domain/session.mts";
import { sessionsKey } from "../../queries/sessions.mts";
import { type ChatSettings, effortChangeOf, useChatConfigStore } from "../../stores/chat-config.mts";
import { type HistoryActions, JUMP_SPAN, LOAD_STEP, TRIM_TO } from "./history-window.mts";
import {
  type SwitchPrompt,
  afterHostCrash,
  createSessionChangeGate,
  createSerialRunner,
  createSwitchGate,
  switchPromptOf,
} from "./session-change.mts";
import { useRepoSettings } from "../../stores/repo-settings.mts";

export type AgentClient = HostClient<AgentCommands, AgentEvent>;

// 승인·질문 답이 끝났는지: 성공 또는 이미 끝난 요청(다시 눌러도 소용없음). 시간 초과·Host 재시작이면 카드를 남겨 다시 누르게
export const replySettled = (result: IpcResult<unknown> | undefined): boolean =>
  result !== undefined && (result.ok || result.error.code === "INVALID_INPUT");

/**
 * 전하지 못한 메시지의 글 (입력창은 보낼 때 이미 비워짐 — 되돌려 다시 보내게)
 * @param linked - false면 로그인 카드가 메시지를 들고 있다가 연결되면 보냄 (잃지 않음)
 * @returns 되돌릴 글, 없으면 null
 */
export const unsentDraftOf = (
  text: string,
  state: { readonly linked: boolean; readonly ready: boolean; readonly sent: IpcResult<unknown> | null },
): string | null => {
  const draft = text.trim();
  const lost = (state.linked && !state.ready) || state.sent?.ok === false;
  return lost && draft !== "" ? draft : null;
};

// 보냈지만 시작하지 않은 메시지들의 글 (보낸 순서)
export const unsentTextOf = (queued: readonly QueuedMessage[]): string =>
  queued
    .map((message) => message.text)
    .filter(Boolean)
    .join("\n\n");

// 대화 시작에 쓰는 설정: 보호 브랜치 (GT-14, 저장소 설정), 출력 스타일 (전역)
const loadStartSettings = async (): Promise<{
  readonly protectedBranches: readonly string[];
  readonly outputStyle: string | null;
  readonly systemPrompt: string;
}> => {
  const settings = hasAdeBridge() ? await window.ade.invoke("settings.get", {}) : null;
  return {
    protectedBranches: useRepoSettings.getState().settings.protectedBranches,
    outputStyle: settings?.ok ? settings.value.outputStyle : null,
    systemPrompt: settings?.ok ? settings.value.systemPrompt : "",
  };
};

// 시스템 프롬프트 덧붙임: 사용자 설정 + 리버스 SSH 대상 서버 안내 (빈 것은 뺌)
export const systemPromptAppendOf = (custom: string, target: RsshHost | null): string | undefined =>
  [custom.trim(), target ? rsshSystemPrompt(target) : ""].filter(Boolean).join("\n\n") || undefined;

/**
 * 대화 연결 (M2-08): Agent Host 이벤트 → (델타 묶음) → 채팅 스토어, 입력·중단·승인 → chat.* 명령
 * 첫 메시지를 보낼 때 대화를 시작 (chat.start)
 * @param onError - 원인 + 다음 행동 문구 (토스트)
 */
export const useChatController = (client: AgentClient | null, cwd: string, onError: (message: string) => void) => {
  const dispatch = useChatStore((state) => state.dispatch);
  // 이 대화 탭 범위 (Host 크래시·⌘N은 그 탭 것만)
  const scope = useChatScope();
  const chatApi = useChatStore.useApi();
  const chatConfigApi = useChatConfigStore.useApi();
  const rsshApi = useRsshTarget.useApi();
  const queryClient = useQueryClient();
  // resumeId: 이어갈 지난 대화 (다음 메시지에서 resume으로 시작)
  const session = useRef<{ started: boolean; resumeId: string | null }>({ started: false, resumeId: null });
  // 새 대화·이어가기의 이전 세션 정리 (Host가 최대 2초 기다림): 그동안 보낸 메시지는 정리가 끝난 뒤 새 세션으로
  // 기다리지 않으면 이미 비운 옛 세션에 보내져 "진행 중인 대화가 없습니다"로 사라짐
  const switching = useMemo(createSwitchGate, []);
  // 보내기는 차례로: 대화 시작 중에 또 보내면 chat.start가 두 번 불려 앞 메시지가 지워지고 말풍선이 한 칸씩 밀림
  const sending = useMemo(createSerialRunner, []);

  // 새 대화 기본값을 설정 바에 불러옴 (ST-03, CF-06)
  useEffect(() => {
    hasAdeBridge() &&
      void window.ade.invoke("settings.get", {}).then((result) => {
        result.ok && chatConfigApi.getState().load(result.value.defaults);
        result.ok && chatConfigApi.getState().setHiddenModels(result.value.hiddenModels);
      });
    // 설정 창에서 모델 표시를 바꾸면 모델 메뉴에 바로 반영
    return hasAdeBridge()
      ? onScopeEvent(scope, (event) => {
          event.type === "settings.changed" && chatConfigApi.getState().setHiddenModels(event.config.hiddenModels);
        })
      : undefined;
  }, [scope, chatConfigApi]);

  // 계정·CLI가 지원하는 모델 목록 (M0-S4): 프로젝트를 열면 바로(메시지 없는 확인 쿼리, UX 3), 세션이 뜨면 다시
  useEffect(() => {
    const load = (input: { readonly cwd?: string }): void =>
      void client?.request("chat.models", input).then(async (result) => {
        result.ok && result.value.length > 0 && chatConfigApi.getState().setModels(result.value);
        // 설정 창 기본 모델·출력 스타일 선택지도 같은 목록으로
        const styles = result.ok && result.value.length > 0 ? await client.request("chat.outputStyles", {}) : null;
        result.ok &&
          result.value.length > 0 &&
          hasAdeBridge() &&
          void window.ade.invoke("models.report", {
            models: [...result.value],
            ...(styles?.ok && styles.value.length > 0 ? { outputStyles: [...styles.value] } : {}),
          });
      });
    load({ cwd });
    // session.init은 턴마다 오므로 세션이 바뀔 때만 (같은 세션의 다음 턴은 목록이 같음)
    const sessionChanged = createSessionChangeGate();
    // CLI가 바뀌면(업데이트·경로 변경) 확인 쿼리로 새 목록을 바로 받음
    return client?.onEvent((event) => {
      sessionChanged(event) ? load({}) : event.type === "models.changed" && load({ cwd });
      // "항상 허용"으로 CLI가 모드를 바꿈: 설정 바를 실제 모드로 (다시 setConfig를 보내지 않음)
      event.type === "permissions.mode" && chatConfigApi.getState().update({ permissionMode: event.mode }, false);
    });
  }, [client, cwd, chatConfigApi]);

  // 이벤트 구독 (조각은 프레임당 한 번), 프로젝트를 나가면 비움
  useEffect(() => {
    const batcher = createDeltaBatcher((events) => events.forEach(dispatch));
    // thinking은 받은 시각을 붙임 (얼마나 생각했는지, 목업 05-05)
    const off = client?.onEvent((event) =>
      batcher.push(event.type === "thinking.delta" ? { ...event, at: Date.now() } : event),
    );
    return () => {
      off?.();
      batcher.flush();
    };
  }, [client, dispatch]);

  useEffect(() => () => dispatch({ type: "local.reset" }), [cwd, dispatch]);

  // Agent Host가 죽으면 대기 승인 "중단됨", 다음 메시지에서 같은 대화를 이어서 다시 시작 (M2-05)
  useEffect(
    () =>
      hasAdeBridge()
        ? onScopeEvent(scope, (event) => {
            const crashed = event.type === "host.crashed" && event.host === "agent" && event.workspaceId === scope.id;
            // 턴이 가져가지 않은 메시지는 새 Host로 넘어가지 않음: 자동으로 다시 보내면 두 번 실행될 수 있어 입력창으로
            const unstarted = crashed ? chatApi.getState().queued : [];
            const draft = unsentTextOf(unstarted);
            crashed && dispatch({ type: "local.hostCrashed" });
            draft && requestComposerReturn(draft, scope);
            unstarted.some((message) => message.attachments.length > 0) &&
              onError("Claude에 전달되지 않은 메시지를 되돌렸습니다. 첨부는 다시 넣어 주세요.");
            crashed && (session.current = afterHostCrash(session.current, chatApi.getState().session?.id ?? null));
          })
        : undefined,
    [dispatch, chatApi, scope, onError],
  );

  const resume = useCallback(
    async (sessionId: string): Promise<void> => {
      // 기록 불러오기·정리·상태 갱신·기록 채우기를 한 묶음으로: 그동안 보낸 메시지는 끝난 뒤 resume으로 시작
      await switching.run(async () => {
        // 고른 순간 화면·목록이 반응 (목업 10-08): 기록이 오면 채우기와 함께 끝남
        dispatch({ type: "local.loadingSession", sessionId });
        // 긴 대화는 마지막 창만 (앞쪽은 맨 위 경계에서 다시 불러옴)
        const replay = await client?.request("sessions.replay", { cwd, sessionId, range: { last: TRIM_TO } });
        replay && !replay.ok && onError(failureMessage("대화 기록을 불러오지 못했습니다.", replay.error));
        !replay?.ok && dispatch({ type: "local.loadingSession", sessionId: null });
        const stopped = replay?.ok ? await client?.request("chat.stop", {}) : null;
        stopped && (session.current = { started: false, resumeId: sessionId });
        // 다른 대화를 열면 리버스 SSH 대화는 사라짐
        stopped && releaseRssh(rsshApi, scope.id);
        stopped && chatConfigApi.getState().markStarted();
        // 지난 대화가 언제 끝났는지 (목록의 마지막 수정 시각, 이어가면 바뀌므로 지금 기억)
        const endedAt =
          queryClient
            .getQueryData<readonly SessionListItem[]>(sessionsKey(cwd))
            ?.find((item) => item.sessionId === sessionId)?.lastModified ?? null;
        replay?.ok &&
          dispatch({
            type: "local.hydrate",
            sessionId,
            endedAt,
            items: replay.value.items,
            page: { before: replay.value.before, after: replay.value.after, firstPrompt: replay.value.firstPrompt },
          });
      });
    },
    [client, cwd, dispatch, onError, switching, queryClient, chatConfigApi, rsshApi, scope.id],
  );

  const send = useCallback(
    (text: string, attachments: readonly Attachment[] = []): Promise<void> =>
      sending(async () => {
        await switching.settled();
        // 리버스 SSH 대화 (목업 19): 보내기 전에 공유 연결 확인 — 없으면 대화 안 로그인 카드를 띄우고 메시지는 들고 있다가 연결되면 보냄
        const target = rsshApi.getState().host;
        const linked = target === null || (await linkRssh(rsshApi, target, scope.id));
        linked || holdMessage(rsshApi, text, attachments);
        // 바깥(터미널)에서 이어진 대화: 먼저 다시 불러와 이어감 — 낡은 상태에서 보내면 기록이 두 갈래로 갈라짐 (목업 10-12)
        const current = chatApi.getState();
        const stale = current.externalUpdate ? (current.session?.id ?? current.resumed?.sessionId ?? null) : null;
        stale && (await resume(stale));
        const message = toUserMessage(text, attachments);
        const trimmed = message.text.trim() || (message.images ? "(이미지)" : "");
        const needsStart = linked && client !== null && trimmed !== "" && !session.current.started;
        const { protectedBranches, outputStyle, systemPrompt } = needsStart
          ? await loadStartSettings()
          : { protectedBranches: [], outputStyle: null, systemPrompt: "" };
        // 단계에 붙은 새 대화면 작업 맥락을 덧붙임 (이어가는 대화·리버스 SSH 대화는 빼고)
        const planPrompt =
          needsStart && target === null && !session.current.resumeId
            ? (usePlanStart.of(scope).getState().prepare?.() ?? null)
            : null;
        const systemPromptAppend = systemPromptAppendOf([systemPrompt, planPrompt ?? ""].join("\n\n"), target);
        // 리버스 SSH 대화는 프로젝트가 아닌 전용 작업 폴더에서 (대화 기록이 프로젝트 대화 목록에 섞이지 않음)
        const config: ChatConfig = {
          cwd: (target && rsshApi.getState().cwd) || cwd,
          ...chatConfigApi.getState().settings,
        };
        const ponytailLevel = chatConfigApi.getState().ponytail;
        const started = needsStart
          ? await client.request("chat.start", {
              config,
              protectedBranches: [...protectedBranches],
              ...(outputStyle ? { outputStyle } : {}),
              ...(ponytailLevel ? { ponytailLevel } : {}),
              // 대상 서버를 세션에 넣어 사용자가 따로 설명하지 않아도 됨
              ...(systemPromptAppend ? { systemPromptAppend } : {}),
              ...(session.current.resumeId ? { resumeSessionId: session.current.resumeId } : {}),
            })
          : null;
        started && !started.ok && onError(failureMessage("대화를 시작하지 못했습니다.", started.error));
        started?.ok && (session.current.started = true);
        started?.ok && chatConfigApi.getState().markStarted();
        const ready = linked && client && trimmed && session.current.started;
        // 말풍선에는 사용자가 쓴 글만, 첨부는 구조화된 요약으로 (전송 본문과 분리)
        const shown = attachments.flatMap((attachment) => toSentAttachment(attachment) ?? []);
        const messageId = crypto.randomUUID();
        ready && dispatch({ type: "local.sent", id: messageId, text: text.trim(), attachments: shown });
        const sent = ready
          ? await client.request("chat.send", { messageId, message: { ...message, text: trimmed } })
          : null;
        // 보내는 사이 Host가 죽었으면 대기 메시지와 함께 이미 입력창으로 되돌림
        const returned = Boolean(ready) && !chatApi.getState().queued.some((queued) => queued.id === messageId);
        sent && !sent.ok && dispatch({ type: "local.unsent", id: messageId });
        sent && !sent.ok && onError(failureMessage("메시지를 보내지 못했습니다.", sent.error));
        const draft = unsentDraftOf(text, { linked, ready: Boolean(ready), sent });
        draft && !returned && requestComposerRestore(draft, scope);
      }),
    [client, cwd, dispatch, onError, switching, sending, resume, chatApi, chatConfigApi, rsshApi, scope],
  );

  // 로그인 카드에서 연결되면 들고 있던 메시지를 보냄
  useEffect(() => resendOnConnect(rsshApi, (text, attachments) => void send(text, attachments)), [rsshApi, send]);

  // 이 대화의 "항상 허용" 규칙 모두 해제 (CH-17)
  const clearSessionRules = useCallback(async (): Promise<void> => {
    const result = await client?.request("chat.clearSessionRules", {});
    result && !result.ok && onError(failureMessage("허용 규칙을 해제하지 못했습니다.", result.error));
  }, [client, onError]);

  const interrupt = useCallback(async (): Promise<void> => {
    await client?.request("chat.interrupt", {});
  }, [client]);

  const respond = useCallback(
    async (requestId: RequestId, decision: ApprovalDecision): Promise<void> => {
      const result = await client?.request("chat.approve", { requestId, decision });
      result && !result.ok && onError(failureMessage("승인 응답을 보내지 못했습니다.", result.error));
      replySettled(result) &&
        dispatch({
          type: "local.approvalResolved",
          requestId,
          status: decision.behavior === "deny" ? "denied" : decision.scope === "session" ? "allowedSession" : "allowed",
          ...(decision.behavior === "deny" ? { reason: decision.message } : {}),
        });
    },
    [client, dispatch, onError],
  );

  // 질문 답 (M0-S15): null이면 건너뛰기. 보낸 뒤 카드를 한 줄로 접음
  const answer = useCallback(
    async (requestId: RequestId, value: QuestionAnswer | null): Promise<void> => {
      const result = await client?.request("chat.answer", {
        requestId,
        answer: value
          ? {
              answers: { ...value.answers },
              ...(value.annotations ? { annotations: { ...value.annotations } } : {}),
            }
          : { skip: true },
      });
      result && !result.ok && onError(failureMessage("답을 보내지 못했습니다.", result.error));
      replySettled(result) && dispatch({ type: "local.questionResolved", requestId, answers: value?.answers ?? null });
    },
    [client, dispatch, onError],
  );

  // 새 대화: 현재 세션을 멈추고 화면을 비움 (다음 메시지에서 새로 시작)
  const newChat = useCallback(async (): Promise<void> => {
    await switching.run(async () => {
      await client?.request("chat.stop", {});
      // 리버스 SSH 대화가 사라짐: 서버 지정을 풀고 연결을 놓음 (목업 19)
      releaseRssh(rsshApi, scope.id);
      session.current = { started: false, resumeId: null };
      chatConfigApi.getState().markStarted();
      dispatch({ type: "local.reset" });
    });
  }, [client, dispatch, switching, chatConfigApi, rsshApi, scope.id]);

  // 지난 대화 이어가기 (M3-03, SS-03): 기록을 화면에 채우고, 다음 메시지에서 resume으로 시작

  // 대화 전환 확인: 응답 중·승인 대기·대기 메시지가 있으면 사용자가 고를 때까지 미룸 (조용히 멈추지 않게)
  const [pendingSwitch, setPendingSwitch] = useState<{
    readonly prompt: SwitchPrompt;
    readonly run: () => Promise<void>;
    readonly resolve: (switched: boolean) => void;
  } | null>(null);
  const guarded = useCallback(
    (target: "new" | "resume", run: () => Promise<void>): Promise<boolean> => {
      const state = chatApi.getState();
      const prompt = switchPromptOf(
        {
          running: state.running,
          pendingApprovals: state.approvals.filter((approval) => approval.status === "pending").length,
          queued: state.queued.length,
        },
        target,
      );
      return prompt
        ? new Promise<boolean>((resolve) => setPendingSwitch({ prompt, run, resolve }))
        : run().then(() => true);
    },
    [chatApi],
  );
  const guardedNewChat = useCallback((): Promise<boolean> => guarded("new", newChat), [guarded, newChat]);
  const guardedResume = useCallback(
    (sessionId: string): Promise<boolean> => guarded("resume", () => resume(sessionId)),
    [guarded, resume],
  );
  // 확인·취소는 한 번만: 확인 버튼이 대화상자를 닫으면서 취소(onOpenChange)도 부르므로, 이미 가져간 확인을 취소가 false로 덮지 않게 ref로 가져감
  const pendingSwitchRef = useRef(pendingSwitch);
  pendingSwitchRef.current = pendingSwitch;
  const takePendingSwitch = useCallback(() => {
    const pending = pendingSwitchRef.current;
    pendingSwitchRef.current = null;
    setPendingSwitch(null);
    return pending;
  }, []);
  const confirmSwitch = useCallback((): void => {
    const pending = takePendingSwitch();
    void pending?.run().then(() => pending.resolve(true));
  }, [takePendingSwitch]);
  const cancelSwitch = useCallback((): void => {
    takePendingSwitch()?.resolve(false);
  }, [takePendingSwitch]);

  // ⌘N 새 대화 (메뉴 명령): 들어가 있는 작업 공간의 보이는 대화 탭만
  useEffect(
    () =>
      hasAdeBridge()
        ? onChatEvent(scope, (event) => {
            event.type === "menu.command" && event.command === "chat.new" && void guardedNewChat();
          })
        : undefined,
    [guardedNewChat, scope],
  );

  // 설정 바 변경: 모델·권한 모드·effort는 대화 중에도 바로 적용, thinking은 다음 대화부터 (CF-01~05)
  const changeConfig = useCallback(
    async (patch: Partial<ChatSettings>): Promise<void> => {
      const before = chatConfigApi.getState().settings;
      chatConfigApi.getState().update(patch, session.current.started);
      const effort = effortChangeOf(before, chatConfigApi.getState().settings);
      const live =
        session.current.started && (patch.model !== undefined || patch.permissionMode !== undefined || effort !== null);
      const result =
        live && client
          ? await client.request("chat.setConfig", {
              ...(patch.model ? { model: patch.model } : {}),
              ...(patch.permissionMode ? { permissionMode: patch.permissionMode } : {}),
              ...(effort ? { effort } : {}),
            })
          : null;
      // 적용하지 못한 effort가 적용된 것처럼 보이지 않게
      result && !result.ok && effort && chatConfigApi.getState().update({ effort: before.effort }, true);
      result && !result.ok && onError(failureMessage("설정을 바꾸지 못했습니다.", result.error));
    },
    [client, onError, chatConfigApi],
  );

  // 되감기 (M4-08): 대화만 그 메시지 전으로 (파일은 유지), 화면에서 대상 턴부터 지움
  const rewind = useCallback(
    async (turnId: TurnId, messageId: string): Promise<boolean> => {
      const result = await client?.request("chat.rewind", { messageId, mode: "conversation" });
      result && !result.ok && onError(result.error.message);
      const done = result?.ok ?? false;
      done && dispatch({ type: "local.rewound", turnId, at: Date.now() });
      return done;
    },
    [client, dispatch, onError],
  );

  // 메시지 수정 후 다시 보내기: 대화만 그 메시지 전으로 되감고(파일은 유지) 같은 세션에서 수정한 내용으로 이어감
  const editAndResend = useCallback(
    async (turnId: TurnId, messageId: string, text: string): Promise<boolean> => {
      const trimmed = text.trim();
      // 첨부는 그대로 다시 보냄 (이미지는 원본을 두지 않아 제외). 되감으면 턴이 지워지므로 먼저 읽음
      const attachments = chatApi.getState().turns.find((turn) => turn.id === turnId)?.userAttachments ?? [];
      const kept = resendable(attachments);
      const done = trimmed !== "" && (await rewind(turnId, messageId));
      const newId = crypto.randomUUID();
      done &&
        dispatch({
          type: "local.sent",
          id: newId,
          text: trimmed,
          attachments: attachments.filter((attachment) => attachment.kind !== "image"),
        });
      const sent = done
        ? await client?.request("chat.send", { messageId: newId, message: toUserMessage(trimmed, kept) })
        : null;
      const returned = !chatApi.getState().queued.some((queued) => queued.id === newId);
      sent && !sent.ok && dispatch({ type: "local.unsent", id: newId });
      sent && !sent.ok && onError(failureMessage("메시지를 보내지 못했습니다.", sent.error));
      sent && !sent.ok && !returned && requestComposerRestore(trimmed, scope);
      return done;
    },
    [client, dispatch, onError, rewind, chatApi, scope],
  );

  // 긴 대화 숨김: 창 앞 턴을 JSONL에서 다시 불러옴 (창 첫 프롬프트 uuid 앞으로)
  const loadOlder = useCallback(async (): Promise<boolean> => {
    const { history, turns } = chatApi.getState();
    const anchor = turns.find((turn) => turn.sourceId !== null)?.sourceId ?? null;
    const page =
      history && anchor
        ? await client?.request("sessions.replay", {
            cwd,
            sessionId: history.sessionId,
            range: { before: anchor, limit: LOAD_STEP },
          })
        : null;
    const found = page?.ok === true && page.value.items.length > 0;
    page?.ok === false && onError(failureMessage("이전 대화를 불러오지 못했습니다.", page.error));
    (page?.ok === true || !anchor) &&
      !found &&
      onError("이전 대화를 찾지 못했습니다. 대화 기록 파일이 바뀌었을 수 있습니다.");
    found && dispatch({ type: "local.prepend", items: page.value.items, before: page.value.before });
    return found;
  }, [client, cwd, dispatch, onError, chatApi]);

  // 프롬프트 주변을 불러와 과거 보기 (응답 중에는 진행 중인 턴이 창에서 빠지므로 막음)
  const jumpTo = useCallback(
    async (uuid: string): Promise<boolean> => {
      const { history, running } = chatApi.getState();
      running && onError("응답이 끝난 뒤 이동할 수 있습니다.");
      const page =
        history && !running
          ? await client?.request("sessions.replay", {
              cwd,
              sessionId: history.sessionId,
              range: { around: uuid, limit: JUMP_SPAN },
            })
          : null;
      const found = page?.ok === true && page.value.items.length > 0;
      page && !found && onError("이 프롬프트를 불러오지 못했습니다.");
      found &&
        dispatch({ type: "local.jump", items: page.value.items, before: page.value.before, after: page.value.after });
      return found;
    },
    [client, cwd, dispatch, onError, chatApi],
  );

  const listPrompts = useCallback(async () => {
    // 숨긴 턴이 없는 새 대화는 지금 세션 기록에서
    const state = chatApi.getState();
    const sessionId = state.history?.sessionId ?? state.session?.id ?? null;
    const result = sessionId ? await client?.request("sessions.prompts", { cwd, sessionId }) : null;
    result && !result.ok && onError(failureMessage("프롬프트 목록을 불러오지 못했습니다.", result.error));
    return result?.ok ? result.value : [];
  }, [client, cwd, onError, chatApi]);

  const history = useMemo((): HistoryActions => ({ loadOlder, jumpTo, listPrompts }), [loadOlder, jumpTo, listPrompts]);

  // 백그라운드 작업 중지·출력 (M3-06)
  const stopJob = useCallback(
    async (taskId: string): Promise<void> => {
      const result = await client?.request("jobs.stop", { taskId });
      result && !result.ok && onError(result.error.message);
    },
    [client, onError],
  );
  const jobOutput = useCallback(
    async (taskId: string): Promise<string | null> => {
      const result = await client?.request("jobs.output", { taskId });
      return result?.ok ? result.value.text : (result?.error.message ?? null);
    },
    [client],
  );

  // 실행 중인 Bash·서브에이전트를 백그라운드로 (M0-S15): 턴은 바로 이어지고 작업은 작업 탭에서
  const sendToBackground = useCallback(
    async (toolUseId: string): Promise<void> => {
      const result = await client?.request("jobs.background", { toolUseId });
      result && !result.ok && onError(result.error.message);
      result?.ok && !result.value.moved && onError("이미 끝났거나 백그라운드로 옮길 수 없는 작업입니다.");
    },
    [client, onError],
  );
  // 컨텍스트 구성 (/context): 세션이 없으면 null
  const contextUsage = useCallback(async (): Promise<ContextBreakdown | null> => {
    const result = await client?.request("chat.contextUsage", {});
    return result?.ok ? result.value : null;
  }, [client]);

  return {
    send,
    interrupt,
    clearSessionRules,
    respond,
    answer,
    sendToBackground,
    contextUsage,
    newChat: guardedNewChat,
    resume: guardedResume,
    // 확인 없이 멈추고 비움 (대화 탭을 닫을 때)
    reset: newChat,
    // 전환 확인 대화상자 (null이면 없음)
    switchPrompt: pendingSwitch?.prompt ?? null,
    confirmSwitch,
    cancelSwitch,
    changeConfig,
    stopJob,
    jobOutput,
    rewind,
    editAndResend,
    history,
  };
};

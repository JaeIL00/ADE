import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { failureMessage } from "../../lib/error-text.mts";
import type { AgentEvent, ApprovalDecision, ChatConfig } from "#shared/domain/agent.mts";
import { type Attachment, resendable, toSentAttachment, toUserMessage } from "#shared/domain/attachment.mts";
import type { RequestId, TurnId } from "#shared/domain/brand.mts";
import type { QuestionAnswer } from "#shared/domain/question.mts";
import type { ContextBreakdown } from "#shared/domain/usage.mts";
import type { AgentCommands } from "#shared/ipc/agent.contract.mts";
import type { HostClient } from "../../ipc/host-client.mts";
import { createDeltaBatcher } from "../../ipc/delta-batcher.mts";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { useChatStore } from "../../stores/chat.mts";
import type { SessionListItem } from "#shared/domain/session.mts";
import { sessionsKey } from "../../queries/sessions.mts";
import { type ChatSettings, useChatConfigStore } from "../../stores/chat-config.mts";
import { type HistoryActions, JUMP_SPAN, LOAD_STEP, TRIM_TO } from "./history-window.mts";
import {
  type SwitchPrompt,
  afterHostCrash,
  createSessionChangeGate,
  createSwitchGate,
  switchPromptOf,
} from "./session-change.mts";

export type AgentClient = HostClient<AgentCommands, AgentEvent>;

// 대화 시작에 쓰는 설정: 보호 브랜치 (GT-14), 출력 스타일
const loadStartSettings = async (): Promise<{
  readonly protectedBranches: readonly string[];
  readonly outputStyle: string | null;
}> => {
  const settings = hasAdeBridge() ? await window.ade.invoke("settings.get", {}) : null;
  return settings?.ok
    ? { protectedBranches: settings.value.git.protectedBranches, outputStyle: settings.value.outputStyle }
    : { protectedBranches: [], outputStyle: null };
};

/**
 * 대화 연결 (M2-08): Agent Host 이벤트 → (델타 묶음) → 채팅 스토어, 입력·중단·승인 → chat.* 명령
 * 첫 메시지를 보낼 때 대화를 시작 (chat.start)
 * @param onError - 원인 + 다음 행동 문구 (토스트)
 */
export const useChatController = (client: AgentClient | null, cwd: string, onError: (message: string) => void) => {
  const dispatch = useChatStore((state) => state.dispatch);
  const queryClient = useQueryClient();
  // resumeId: 이어갈 지난 대화 (다음 메시지에서 resume으로 시작)
  const session = useRef<{ started: boolean; resumeId: string | null }>({ started: false, resumeId: null });
  // 새 대화·이어가기의 이전 세션 정리 (Host가 최대 2초 기다림): 그동안 보낸 메시지는 정리가 끝난 뒤 새 세션으로
  // 기다리지 않으면 이미 비운 옛 세션에 보내져 "진행 중인 대화가 없습니다"로 사라짐
  const switching = useMemo(createSwitchGate, []);

  // 새 대화 기본값을 설정 바에 불러옴 (ST-03, CF-06)
  useEffect(() => {
    hasAdeBridge() &&
      void window.ade.invoke("settings.get", {}).then((result) => {
        result.ok && useChatConfigStore.getState().load(result.value.defaults);
        result.ok && useChatConfigStore.getState().setHiddenModels(result.value.hiddenModels);
      });
    // 설정 창에서 모델 표시를 바꾸면 모델 메뉴에 바로 반영
    return hasAdeBridge()
      ? window.ade.onMainEvent((event) => {
          event.type === "settings.changed" && useChatConfigStore.getState().setHiddenModels(event.config.hiddenModels);
        })
      : undefined;
  }, []);

  // 계정·CLI가 지원하는 모델 목록 (M0-S4): 프로젝트를 열면 바로(메시지 없는 확인 쿼리, UX 3), 세션이 뜨면 다시
  useEffect(() => {
    const load = (input: { readonly cwd?: string }): void =>
      void client?.request("chat.models", input).then(async (result) => {
        result.ok && result.value.length > 0 && useChatConfigStore.getState().setModels(result.value);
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
      event.type === "permissions.mode" && useChatConfigStore.getState().update({ permissionMode: event.mode }, false);
    });
  }, [client, cwd]);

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
        ? window.ade.onMainEvent((event) => {
            const crashed = event.type === "host.crashed" && event.host === "agent";
            crashed && dispatch({ type: "local.hostCrashed" });
            crashed && (session.current = afterHostCrash(session.current, useChatStore.getState().session?.id ?? null));
          })
        : undefined,
    [dispatch],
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
        stopped && useChatConfigStore.getState().markStarted();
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
    [client, cwd, dispatch, onError, switching, queryClient],
  );

  const send = useCallback(
    async (text: string, attachments: readonly Attachment[] = []): Promise<void> => {
      await switching.settled();
      // 바깥(터미널)에서 이어진 대화: 먼저 다시 불러와 이어감 — 낡은 상태에서 보내면 기록이 두 갈래로 갈라짐 (목업 10-12)
      const current = useChatStore.getState();
      const stale = current.externalUpdate ? (current.session?.id ?? current.resumed?.sessionId ?? null) : null;
      stale && (await resume(stale));
      const message = toUserMessage(text, attachments);
      const trimmed = message.text.trim() || (message.images ? "(이미지)" : "");
      const needsStart = client !== null && trimmed !== "" && !session.current.started;
      const { protectedBranches, outputStyle } = needsStart
        ? await loadStartSettings()
        : { protectedBranches: [], outputStyle: null };
      const config: ChatConfig = { cwd, ...useChatConfigStore.getState().settings };
      const started = needsStart
        ? await client.request("chat.start", {
            config,
            protectedBranches: [...protectedBranches],
            ...(outputStyle ? { outputStyle } : {}),
            ...(session.current.resumeId ? { resumeSessionId: session.current.resumeId } : {}),
          })
        : null;
      started && !started.ok && onError(failureMessage("대화를 시작하지 못했습니다.", started.error));
      started?.ok && (session.current.started = true);
      started?.ok && useChatConfigStore.getState().markStarted();
      const ready = client && trimmed && session.current.started;
      // 말풍선에는 사용자가 쓴 글만, 첨부는 구조화된 요약으로 (전송 본문과 분리)
      const shown = attachments.flatMap((attachment) => toSentAttachment(attachment) ?? []);
      ready && dispatch({ type: "local.sent", text: text.trim(), attachments: shown });
      const sent = ready ? await client.request("chat.send", { message: { ...message, text: trimmed } }) : null;
      sent && !sent.ok && onError(failureMessage("메시지를 보내지 못했습니다.", sent.error));
    },
    [client, cwd, dispatch, onError, switching, resume],
  );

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
      dispatch({ type: "local.questionResolved", requestId, answers: value?.answers ?? null });
    },
    [client, dispatch, onError],
  );

  // 새 대화: 현재 세션을 멈추고 화면을 비움 (다음 메시지에서 새로 시작)
  const newChat = useCallback(async (): Promise<void> => {
    await switching.run(async () => {
      await client?.request("chat.stop", {});
      session.current = { started: false, resumeId: null };
      useChatConfigStore.getState().markStarted();
      dispatch({ type: "local.reset" });
    });
  }, [client, dispatch, switching]);

  // 지난 대화 이어가기 (M3-03, SS-03): 기록을 화면에 채우고, 다음 메시지에서 resume으로 시작

  // 대화 전환 확인: 응답 중·승인 대기·대기 메시지가 있으면 사용자가 고를 때까지 미룸 (조용히 멈추지 않게)
  const [pendingSwitch, setPendingSwitch] = useState<{
    readonly prompt: SwitchPrompt;
    readonly run: () => Promise<void>;
    readonly resolve: (switched: boolean) => void;
  } | null>(null);
  const guarded = useCallback((target: "new" | "resume", run: () => Promise<void>): Promise<boolean> => {
    const state = useChatStore.getState();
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
  }, []);
  const guardedNewChat = useCallback((): Promise<boolean> => guarded("new", newChat), [guarded, newChat]);
  const guardedResume = useCallback(
    (sessionId: string): Promise<boolean> => guarded("resume", () => resume(sessionId)),
    [guarded, resume],
  );
  const confirmSwitch = useCallback((): void => {
    const pending = pendingSwitch;
    setPendingSwitch(null);
    void pending?.run().then(() => pending.resolve(true));
  }, [pendingSwitch]);
  const cancelSwitch = useCallback((): void => {
    pendingSwitch?.resolve(false);
    setPendingSwitch(null);
  }, [pendingSwitch]);

  // ⌘N 새 대화 (메뉴 명령)
  useEffect(
    () =>
      hasAdeBridge()
        ? window.ade.onMainEvent((event) => {
            event.type === "menu.command" && event.command === "chat.new" && void guardedNewChat();
          })
        : undefined,
    [guardedNewChat],
  );

  // 설정 바 변경: 모델·권한 모드는 대화 중에도 바로 적용, effort·thinking은 다음 대화부터 (CF-01~05)
  const changeConfig = useCallback(
    async (patch: Partial<ChatSettings>): Promise<void> => {
      useChatConfigStore.getState().update(patch, session.current.started);
      const live = session.current.started && (patch.model !== undefined || patch.permissionMode !== undefined);
      const result =
        live && client
          ? await client.request("chat.setConfig", {
              ...(patch.model ? { model: patch.model } : {}),
              ...(patch.permissionMode ? { permissionMode: patch.permissionMode } : {}),
            })
          : null;
      result && !result.ok && onError(failureMessage("설정을 바꾸지 못했습니다.", result.error));
    },
    [client, onError],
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
      const attachments = useChatStore.getState().turns.find((turn) => turn.id === turnId)?.userAttachments ?? [];
      const kept = resendable(attachments);
      const done = trimmed !== "" && (await rewind(turnId, messageId));
      done &&
        dispatch({
          type: "local.sent",
          text: trimmed,
          attachments: attachments.filter((attachment) => attachment.kind !== "image"),
        });
      const sent = done ? await client?.request("chat.send", { message: toUserMessage(trimmed, kept) }) : null;
      sent && !sent.ok && onError(failureMessage("메시지를 보내지 못했습니다.", sent.error));
      return done;
    },
    [client, dispatch, onError, rewind],
  );

  // 긴 대화 숨김: 창 앞 턴을 JSONL에서 다시 불러옴 (창 첫 프롬프트 uuid 앞으로)
  const loadOlder = useCallback(async (): Promise<boolean> => {
    const { history, turns } = useChatStore.getState();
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
  }, [client, cwd, dispatch, onError]);

  // 프롬프트 주변을 불러와 과거 보기 (응답 중에는 진행 중인 턴이 창에서 빠지므로 막음)
  const jumpTo = useCallback(
    async (uuid: string): Promise<boolean> => {
      const { history, running } = useChatStore.getState();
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
    [client, cwd, dispatch, onError],
  );

  const listPrompts = useCallback(async () => {
    // 숨긴 턴이 없는 새 대화는 지금 세션 기록에서
    const state = useChatStore.getState();
    const sessionId = state.history?.sessionId ?? state.session?.id ?? null;
    const result = sessionId ? await client?.request("sessions.prompts", { cwd, sessionId }) : null;
    result && !result.ok && onError(failureMessage("프롬프트 목록을 불러오지 못했습니다.", result.error));
    return result?.ok ? result.value : [];
  }, [client, cwd, onError]);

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

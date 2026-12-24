import { useQueryClient } from "@tanstack/react-query";
import { onScopeEvent } from "../ipc/main-events.mts";
import { toggleTabFocus } from "../stores/tab-focus.mts";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { formatCommitMessage, isSummarized } from "#shared/domain/commit-message.mts";
import { extractPrUrl } from "#shared/domain/pr-request.mts";
import { DEFAULT_THRESHOLDS, limitReleasedMessage, usageNoticeChannels } from "#shared/domain/usage.mts";
import { noticeParts } from "../lib/error-text.mts";
import { useUsageTabStore } from "../stores/usage-tab.mts";
import type { AppSettings } from "#shared/domain/config.mts";
import { useLimitRelease } from "../features/usage/use-limit.mts";
import type { useToast } from "../components/ui/Toast.tsx";
import { initialTracker, trackChange } from "../features/chat/claude-changes.mts";
import type { AgentClient } from "../features/chat/use-chat-controller.mts";
import type { GenerateResult } from "../features/git/CommitComposer.tsx";
import { useUsageAlerts } from "../features/usage/use-usage-alerts.mts";
import { hasAdeBridge } from "../lib/runtime.mts";
import type { WorkspaceClient } from "../queries/fs.mts";
import { queryKeys } from "../queries/workspace-events.mts";
import { claudeMayOpenReview, useLayoutStore } from "../stores/layout.mts";
import { useEditorStore } from "../stores/editor.mts";
import { useChatStore } from "../stores/chat.mts";
import { enteredScope, useScope } from "../stores/scope.mts";
import { useViewPrefs } from "../stores/view-prefs.mts";
import { NO_GUARD } from "#shared/domain/close-guard.mts";
import { useRepoSettings } from "../stores/repo-settings.mts";
import { toggleUiMode, usePreviewStore } from "../features/preview/preview-model.mts";

// 작업 화면(Workspace)의 부수 효과 모음: 컴포넌트는 배치만 맡음

// 저장 안 한 파일 경로 (줄바꿈으로 이은 문자열: 같은 목록이면 같은 값이라 다시 알리지 않음)
const unsavedKeyOf = (tabs: ReturnType<typeof useEditorStore.getState>["tabs"]): string =>
  tabs
    .filter((tab) => tab.dirty && !tab.diff)
    .map((tab) => tab.path)
    .join("\n");

/**
 * 창을 닫기 전에 확인할 상태를 Main에 알림 (⌘W·닫기 버튼·⌘Q가 말없이 잃지 않게)
 * 작업 화면을 떠나면(시작 화면) 확인할 것 없음
 */
export const useCloseGuardSync = (bridged: boolean): void => {
  const scope = useScope();
  const unsavedKey = useEditorStore((state) => unsavedKeyOf(state.tabs));
  const running = useChatStore((state) => state.running);
  useEffect(() => {
    const unsavedFiles = unsavedKey ? unsavedKey.split("\n") : [];
    bridged && void window.ade.invoke("window.setCloseGuard", { unsavedFiles, running, workspaceId: scope.id });
  }, [bridged, unsavedKey, running, scope]);
  useEffect(
    () => () => {
      bridged &&
        void window.ade.invoke("window.setCloseGuard", {
          unsavedFiles: [...NO_GUARD.unsavedFiles],
          running: NO_GUARD.running,
          workspaceId: scope.id,
        });
    },
    [bridged, scope],
  );
};

/**
 * 보기 상태를 Main에 알림: 보기 메뉴의 사이드 패널·검토 패널·하단 패널·간결히 보기·UI 모드 체크 표시 (HIG)
 */
export const useViewStateSync = (bridged: boolean): void => {
  const scope = useScope();
  const side = useLayoutStore((state) => !state.collapsed.side);
  const review = useLayoutStore((state) => !state.collapsed.review);
  const bottom = useLayoutStore((state) => !state.collapsed.bottom);
  const compact = useViewPrefs((state) => state.chatCompact);
  const uiMode = usePreviewStore((state) => state.on);
  useEffect(() => {
    bridged &&
      void window.ade.invoke("window.setViewState", { side, review, bottom, compact, uiMode, workspaceId: scope.id });
  }, [bridged, side, review, bottom, compact, uiMode, scope]);
};

// ⌘K 전체, ⌘P 파일만 (메뉴 명령): 숨겨진 작업 공간은 반응하지 않게 들어간 범위만
export const usePaletteShortcuts = (bridged: boolean, open: (input: string) => void): void => {
  const scope = useScope();
  useEffect(
    () =>
      bridged
        ? onScopeEvent(scope, (event) => {
            const command = event.type === "menu.command" && enteredScope() === scope ? event.command : null;
            command === "palette.open" && open("");
            command === "file.quickOpen" && open("@");
            command === "editor.toggleTabFocus" && toggleTabFocus();
          })
        : undefined,
    [bridged, open, scope],
  );
};

// UI 모드 명령 (⌘⇧I·⌘⇧C·⌘⇧J): 숨겨진 작업 공간은 반응하지 않게 들어간 범위만
export const usePreviewCommands = (bridged: boolean): void => {
  const scope = useScope();
  useEffect(
    () =>
      bridged
        ? onScopeEvent(scope, (event) => {
            const command = event.type === "menu.command" && enteredScope() === scope ? event.command : null;
            const preview = usePreviewStore.of(scope).getState();
            command === "view.uiMode" && toggleUiMode(scope);
            // 선택·겹친 대화는 UI 모드에서만
            command === "preview.pick" && preview.on && preview.dispatch({ type: "pickMode", on: !preview.pickMode });
            command === "preview.toggleChat" &&
              preview.on &&
              preview.dispatch({ type: "overlay", open: preview.overlay !== "open", byUser: true });
          })
        : undefined,
    [bridged, scope],
  );
};

// Claude 실행 결과에 PR URL이 나오면 PR 카드 다시 조회 (PR-07)
export const usePrUrlRefresh = (agentClient: AgentClient | null): void => {
  const queryClient = useQueryClient();
  useEffect(
    () =>
      agentClient?.onEvent((event) => {
        const text =
          event.type === "tool.result" ? event.result.text : event.type === "turn.end" ? (event.resultText ?? "") : "";
        text && extractPrUrl(text) && void queryClient.invalidateQueries({ queryKey: queryKeys.prLookup });
      }),
    [agentClient, queryClient],
  );
};

/**
 * Claude가 파일을 바꾸면 검토 패널에 그 diff를 띄움 (DS 10.1: 비어 있으면 접힘, 사용자가 접어 두면 유지)
 * 계획 모드의 계획 파일은 diff 대신 파일 자체를 매번 열어 탐색기에도 드러냄 (사용자가 접어 뒀어도: 승인할 계획이라)
 * @param openDiff - 검토 패널에 diff 탭 열기
 * @param openPlan - 계획 파일 열기
 */
export const useClaudeChangeReview = (
  agentClient: AgentClient | null,
  root: string,
  openDiff: (path: ProjectPath, staged: boolean) => Promise<void> | void,
  openPlan: (path: ProjectPath) => Promise<void> | void,
): void => {
  const layoutApi = useLayoutStore.useApi();
  const changeTracker = useRef(initialTracker);
  useEffect(
    () =>
      agentClient?.onEvent((event) => {
        const step = trackChange(changeTracker.current, event, root);
        changeTracker.current = step.tracker;
        // 사용자가 직접 접어 뒀으면 띄우지 않음. 펼침은 열기에 성공한 뒤(fileOpened)에만:
        // 먼저 펼치면 파일을 못 열었을 때 "열린 파일 없음"만 있는 빈 패널이 화면 1/3을 차지했음
        step.open && claudeMayOpenReview(layoutApi.getState()) && void openDiff(step.open, false);
        step.plan && void openPlan(step.plan);
      }),
    [agentClient, root, openDiff, openPlan, layoutApi],
  );
};

// 사용량 설정 (US-02, 목업 12-06): 경고 기준 · 알림 방식 · 모델 전환 제안
export type UsageSettings = AppSettings["usage"];
const DEFAULT_USAGE: UsageSettings = { thresholds: [...DEFAULT_THRESHOLDS], notify: "auto", suggestSwitch: true };

/**
 * 사용량 알림 (US-02, 설정 usage): 알림 방식에 따라 토스트 · 비활성이면 시스템 알림. 설정 창에서 바꾸면 바로 따름
 * @returns 사용량 설정
 */
export const useUsageThresholdAlerts = (toast: ReturnType<typeof useToast>): UsageSettings => {
  const scope = useScope();
  const layoutApi = useLayoutStore.useApi();
  const [usage, setUsage] = useState<UsageSettings>(DEFAULT_USAGE);
  useEffect(() => {
    hasAdeBridge() &&
      void window.ade.invoke("settings.get", {}).then((result) => {
        result.ok && setUsage(result.value.usage);
      });
  }, []);
  useEffect(
    () =>
      hasAdeBridge()
        ? onScopeEvent(scope, (event) => {
            event.type === "settings.changed" && setUsage(event.config.usage);
          })
        : undefined,
    [scope],
  );
  const channels = usageNoticeChannels(usage.notify);
  // 토스트는 소식이 제목, 시각이 설명 (목업 11-05) — 기준 알림은 [자세히]로 사용량 탭(어디에 썼는지)
  const send = (message: string, details = false): void => {
    const parts = noticeParts(message);
    channels.toast &&
      void toast.add({
        title: parts.title,
        ...(parts.description ? { description: parts.description } : {}),
        // 기준 넘김은 경고, 한도 풀림은 완료 (색·모양으로 먼저)
        type: details ? "warning" : "success",
        ...(details
          ? {
              actionProps: {
                children: "자세히",
                onClick: () => {
                  useUsageTabStore.getState().show();
                  layoutApi.getState().dispatch({ type: "fileOpened" });
                },
              },
            }
          : {}),
      });
    channels.system &&
      hasAdeBridge() &&
      void window.ade.invoke("notify.send", { kind: "usage", title: "사용량", body: message, workspaceId: scope.id });
  };
  useUsageAlerts(usage.thresholds, (notice) => {
    // 한도 도달은 입력창 배너(role=alert)가 같은 내용을 보여 토스트를 겹치지 않음 (시스템 알림은 창이 비활성일 때만)
    notice.kind === "threshold"
      ? send(notice.message, true)
      : channels.system &&
        hasAdeBridge() &&
        void window.ade.invoke("notify.send", {
          kind: "usage",
          title: "사용량",
          body: notice.message,
          workspaceId: scope.id,
        });
  });
  // 재개 시각이 지나 풀림: 기다리며 다른 일을 하던 사람에게 (KJ)
  useLimitRelease((limitWindow) => send(limitReleasedMessage(limitWindow)));
  return usage;
};

// 커밋 메시지 AI 생성 (M4-05): staged diff(없으면 바뀐 파일 전체)·최근 커밋 → Agent Host 일회성 호출
export const useCommitMessageGenerator = (
  client: WorkspaceClient,
  agentClient: AgentClient | null,
  root: string,
): (() => Promise<GenerateResult>) =>
  useCallback(async (): Promise<GenerateResult> => {
    const staged = await client.request("git.stagedDiff", {});
    const log = staged.ok && staged.value.diff ? await client.request("git.log", { count: 10 }) : null;
    const settings = hasAdeBridge() ? await window.ade.invoke("settings.get", {}) : null;
    // 생성 모델은 전역, 규칙은 저장소 설정 (목업 12-15)
    const commit = {
      model: settings?.ok ? settings.value.commitMessage.model : "haiku",
      rules: useRepoSettings.getState().settings.commit.rules,
    };
    const generated =
      staged.ok && staged.value.diff && agentClient
        ? await agentClient.request(
            "commit.generate",
            {
              cwd: root,
              diff: staged.value.diff,
              stat: staged.value.stat,
              recent: log?.ok ? log.value.map((entry) => entry.subject) : [],
              model: commit.model,
              rules: commit.rules,
            },
            { timeoutMs: 120_000 },
          )
        : null;
    return !staged.ok
      ? { kind: "error", message: staged.error.message }
      : !staged.value.diff
        ? { kind: "noChanges" }
        : !generated
          ? { kind: "error", message: "Claude에 연결되어 있지 않습니다. 잠시 뒤 다시 시도하세요." }
          : generated.ok
            ? {
                kind: "ok",
                text: formatCommitMessage(generated.value),
                // 축약해서 보냈으면 원래 크기를 알림 (목업 08-17)
                ...(isSummarized(staged.value.diff.length) ? { summarizedChars: staged.value.diff.length } : {}),
              }
            : { kind: "error", message: generated.error.message };
  }, [agentClient, client, root]);

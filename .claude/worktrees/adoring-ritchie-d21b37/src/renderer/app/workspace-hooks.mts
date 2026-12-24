import { useQueryClient } from "@tanstack/react-query";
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
import { useViewPrefs } from "../stores/view-prefs.mts";
import { NO_GUARD } from "#shared/domain/close-guard.mts";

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
  const unsavedKey = useEditorStore((state) => unsavedKeyOf(state.tabs));
  const running = useChatStore((state) => state.running);
  useEffect(() => {
    const unsavedFiles = unsavedKey ? unsavedKey.split("\n") : [];
    bridged && void window.ade.invoke("window.setCloseGuard", { unsavedFiles, running });
  }, [bridged, unsavedKey, running]);
  useEffect(
    () => () => {
      bridged &&
        void window.ade.invoke("window.setCloseGuard", {
          unsavedFiles: [...NO_GUARD.unsavedFiles],
          running: NO_GUARD.running,
        });
    },
    [bridged],
  );
};

/**
 * 보기 상태를 Main에 알림: 보기 메뉴의 사이드 패널·검토 패널·하단 패널·간결히 보기 체크 표시 (HIG)
 */
export const useViewStateSync = (bridged: boolean): void => {
  const side = useLayoutStore((state) => !state.collapsed.side);
  const review = useLayoutStore((state) => !state.collapsed.review);
  const bottom = useLayoutStore((state) => !state.collapsed.bottom);
  const compact = useViewPrefs((state) => state.chatCompact);
  useEffect(() => {
    bridged && void window.ade.invoke("window.setViewState", { side, review, bottom, compact });
  }, [bridged, side, review, bottom, compact]);
};

// ⌘K 전체, ⌘P 파일만 (메뉴 명령)
export const usePaletteShortcuts = (bridged: boolean, open: (input: string) => void): void =>
  useEffect(
    () =>
      bridged
        ? window.ade.onMainEvent((event) => {
            event.type === "menu.command" && event.command === "palette.open" && open("");
            event.type === "menu.command" && event.command === "file.quickOpen" && open("@");
            event.type === "menu.command" && event.command === "editor.toggleTabFocus" && toggleTabFocus();
          })
        : undefined,
    [bridged, open],
  );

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
 * @param openDiff - 검토 패널에 diff 탭 열기
 */
export const useClaudeChangeReview = (
  agentClient: AgentClient | null,
  root: string,
  openDiff: (path: ProjectPath, staged: boolean) => Promise<void> | void,
): void => {
  const changeTracker = useRef(initialTracker);
  useEffect(
    () =>
      agentClient?.onEvent((event) => {
        const step = trackChange(changeTracker.current, event, root);
        changeTracker.current = step.tracker;
        // 사용자가 직접 접어 뒀으면 띄우지 않음. 펼침은 열기에 성공한 뒤(fileOpened)에만:
        // 먼저 펼치면 파일을 못 열었을 때 "열린 파일 없음"만 있는 빈 패널이 화면 1/3을 차지했음
        step.open && claudeMayOpenReview(useLayoutStore.getState()) && void openDiff(step.open, false);
      }),
    [agentClient, root, openDiff],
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
        ? window.ade.onMainEvent((event) => {
            event.type === "settings.changed" && setUsage(event.config.usage);
          })
        : undefined,
    [],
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
                  useLayoutStore.getState().dispatch({ type: "fileOpened" });
                },
              },
            }
          : {}),
      });
    channels.system &&
      hasAdeBridge() &&
      void window.ade.invoke("notify.send", { kind: "usage", title: "사용량", body: message });
  };
  useUsageAlerts(usage.thresholds, (notice) => {
    // 한도 도달은 입력창 배너(role=alert)가 같은 내용을 보여 토스트를 겹치지 않음 (시스템 알림은 창이 비활성일 때만)
    notice.kind === "threshold"
      ? send(notice.message, true)
      : channels.system &&
        hasAdeBridge() &&
        void window.ade.invoke("notify.send", { kind: "usage", title: "사용량", body: notice.message });
  });
  // 재개 시각이 지나 풀림: 기다리며 다른 일을 하던 사람에게 (KJ)
  useLimitRelease((limitWindow) => send(limitReleasedMessage(limitWindow)));
  return usage;
};

// 커밋 메시지 AI 생성 (M4-05): staged diff·최근 커밋 → Agent Host 일회성 호출
export const useCommitMessageGenerator = (
  client: WorkspaceClient,
  agentClient: AgentClient | null,
  root: string,
): ((onPartial: (text: string) => void) => Promise<GenerateResult>) =>
  useCallback(
    async (onPartial: (text: string) => void): Promise<GenerateResult> => {
      // 생성 중 조각을 입력창으로 (끝나면 구독 해제)
      const off = agentClient?.onEvent((event) => event.type === "commit.partial" && onPartial(event.text));
      const staged = await client.request("git.stagedDiff", {});
      const log = staged.ok && staged.value.diff ? await client.request("git.log", { count: 10 }) : null;
      const settings = hasAdeBridge() ? await window.ade.invoke("settings.get", {}) : null;
      const commit = settings?.ok ? settings.value.commitMessage : { model: "haiku", rules: "[타입] 한국어 제목" };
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
      off?.();
      return !staged.ok
        ? { kind: "error", message: staged.error.message }
        : !staged.value.diff
          ? { kind: "noStaged" }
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
    },
    [agentClient, client, root],
  );

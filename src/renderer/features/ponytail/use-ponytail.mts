import { useCallback, useEffect, useRef } from "react";
import type { PonytailLevel } from "#shared/domain/ponytail.mts";
import type { ShortcutId } from "#shared/shortcuts.mts";
import { onChatEvent } from "../../ipc/main-events.mts";
import { useChatScope } from "../../stores/scope.mts";
import { errorToast, useToast } from "../../components/ui/Toast.tsx";
import { hasAdeBridge } from "../../lib/runtime.mts";
import { useChatStore } from "../../stores/chat.mts";
import { useChatConfigStore } from "../../stores/chat-config.mts";
import { usePonytailPrefs } from "../../stores/ponytail-prefs.mts";
import { shownLevel, snapshotOf, taskNameOf } from "./ponytail-model.mts";
import { sentTextsOf } from "../chat/turn-text.mts";

// 이 탭의 ponytail 표시 상태 (켜짐이 아니면 캡슐·띠를 그리지 않음)
export const usePonytailView = () => {
  const status = usePonytailPrefs((state) => state.status);
  const confirmed = useChatStore((state) => state.ponytail.level);
  const planned = useChatConfigStore((state) => state.ponytail);
  const pending = useChatConfigStore((state) => state.ponytailPending);
  const started = useChatStore((state) => state.session !== null);
  return {
    on: status?.state === "on",
    started,
    pending,
    level: shownLevel({ confirmed: started ? confirmed : null, planned, defaultLevel: status?.defaultLevel ?? "full" }),
  };
};

/**
 * 레벨 바꾸기 (PT-07·08): 세션 전이면 다음 시작 레벨로만(턴 0), 세션 중이면 `/ponytail <레벨>` 전송(응답 중이면 대기열)
 * @param send - 메시지 보내기 (turn actions sendMessage)
 */
export const usePonytailLevelChange = (send: ((text: string) => void) | undefined) => {
  const config = useChatConfigStore.useApi();
  const chat = useChatStore.useApi();
  return useCallback(
    (level: PonytailLevel): void => {
      const started = chat.getState().session !== null;
      config.getState().setPonytail({ ponytail: level, ponytailPending: started ? level : null });
      started && send?.(`/ponytail ${level}`);
    },
    [config, chat, send],
  );
};

/**
 * 탭마다: 턴이 끝나면 원장 행 upsert (PT-23), 보낸 `/ponytail` 명령이 확인되지 않으면 되돌림 (PT-08)
 * @param title - 대화 목록의 제목 (없으면 첫 프롬프트)
 */
export const usePonytailLedger = (cwd: string, title: string | null): void => {
  const chat = useChatStore.useApi();
  const config = useChatConfigStore.useApi();
  const toast = useToast();
  const turns = useChatStore((state) => state.ponytail.turns);
  // 재사용·호출자는 턴 끝 뒤 Host가 따로 알림: 오면 같은 행을 다시 씀
  const callers = useChatStore((state) => state.ponytail.openCallers);
  const created = useChatStore((state) => state.ponytail.created);
  const confirmed = useChatStore((state) => state.ponytail.level);
  // 세션마다 첫 기록 시각 = 작업 시작 (원장 key)
  const started = useRef<{ readonly session: string; readonly at: number } | null>(null);
  // 같은 탭에서 기록 실패 토스트는 한 번만 (기획 6.6)
  const warned = useRef(false);

  useEffect(() => {
    const pending = config.getState().ponytailPending;
    pending !== null && confirmed === pending && config.getState().setPonytail({ ponytailPending: null });
  }, [confirmed, config]);

  useEffect(() => {
    const state = chat.getState();
    const session = state.session;
    const { status, ledger } = usePonytailPrefs.getState();
    const { ponytail: planned, ponytailPending: pending, setPonytail } = config.getState();
    const level = shownLevel({
      confirmed: state.ponytail.level,
      planned,
      defaultLevel: status?.defaultLevel ?? "full",
    });
    // 확인을 기다리던 명령의 턴이 끝났는데 훅 확인이 없음: 이전 레벨로
    const last = state.turns.at(-1);
    const lastTexts = last ? sentTextsOf(last).map((text) => text.trim()) : [];
    const unconfirmed =
      pending !== null && lastTexts.includes(`/ponytail ${pending}`) && state.ponytail.level !== pending;
    unconfirmed && setPonytail({ ponytail: state.ponytail.level ?? planned ?? "full", ponytailPending: null });
    unconfirmed && toast.add(errorToast("ponytail 레벨을 바꾸지 못했습니다"));
    const begun = session
      ? started.current?.session === session.id
        ? started.current
        : { session: session.id, at: Date.now() }
      : null;
    started.current = begun;
    const record =
      begun && session && turns > 0 && ledger && status?.state === "on" && hasAdeBridge()
        ? window.ade.invoke("ponytail.record", {
            cwd,
            snapshot: snapshotOf(state.ponytail, {
              session: session.id,
              startedAt: begun.at,
              name: taskNameOf(
                title,
                state.turns.map((turn) => turn.userText),
              ),
              model: session.model,
              level,
            }),
          })
        : null;
    void record?.then((result) => {
      const failed = !result.ok && !warned.current;
      failed && (warned.current = true);
      failed && toast.add(errorToast("ponytail 작업 기록을 쓰지 못했습니다"));
      failed && void usePonytailPrefs.getState().refresh();
    });
    // 턴이 끝날 때·지표가 올 때만 (제목·레벨이 바뀌어도 다음 턴에 함께 반영)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turns, callers, created]);
};

// 팔레트 명령 → 레벨·보낼 명령 (PT-13)
const LEVEL_COMMANDS: Readonly<Partial<Record<ShortcutId, PonytailLevel>>> = {
  "ponytail.levelOff": "off",
  "ponytail.levelLite": "lite",
  "ponytail.levelFull": "full",
  "ponytail.levelUltra": "ultra",
};
const SEND_COMMANDS: Readonly<Partial<Record<ShortcutId, string>>> = {
  "ponytail.review": "/ponytail-review",
  "ponytail.audit": "/ponytail-audit",
  "ponytail.debt": "/ponytail-debt",
};

/**
 * 탭마다: 팔레트의 ponytail 레벨·리뷰·전체 점검·부채 명령을 이 대화에서 실행 (켜짐일 때만)
 * @param send - 메시지 보내기 (응답 중이면 대기열)
 */
export const usePonytailCommands = (send: (text: string) => void): void => {
  const chatScope = useChatScope();
  const change = usePonytailLevelChange(send);
  useEffect(
    () =>
      hasAdeBridge()
        ? onChatEvent(chatScope, (event) => {
            const command = event.type === "menu.command" ? event.command : null;
            const on = usePonytailPrefs.getState().status?.state === "on";
            const level = command && on ? LEVEL_COMMANDS[command] : undefined;
            const text = command && on ? SEND_COMMANDS[command] : undefined;
            level && change(level);
            text && send(text);
          })
        : undefined,
    [chatScope, change, send],
  );
};

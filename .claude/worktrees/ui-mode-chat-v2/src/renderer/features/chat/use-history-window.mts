import type { Virtualizer } from "@tanstack/react-virtual";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PromptEntry } from "#shared/domain/replay.mts";
import { type ChatTurn, useChatStore } from "../../stores/chat.mts";
import { type ChatRow, type HistoryActions, TRIM_TO, shouldTrim } from "./history-window.mts";

// 앞에 턴을 붙이기 전 보던 턴: 행 key와 그 행 시작에서 스크롤 위치까지 거리
type Anchor = { readonly key: string; readonly delta: number };

// 따라가기 훅에서 쓰는 동작
type Follow = { readonly following: boolean; readonly hold: () => void; readonly jump: () => void };

/**
 * 긴 대화 숨김 창 (메모리 상한): 바닥에서 창 줄이기, 앞에 불러올 때 보던 위치 유지, 프롬프트로 이동·최신 창 복원
 * @param rows - 가상 스크롤 행 (경계 행 포함)
 * @param lead - 앞 경계 행 수 (턴 index → 행 index)
 */
export const useHistoryWindow = (input: {
  readonly scrollRef: React.RefObject<HTMLDivElement | null>;
  readonly virtualizer: Virtualizer<HTMLDivElement, Element>;
  readonly rows: readonly ChatRow[];
  readonly lead: number;
  readonly turns: readonly ChatTurn[];
  readonly running: boolean;
  readonly jumped: boolean;
  readonly follow: Follow;
  readonly actions: HistoryActions | undefined;
}) => {
  const { scrollRef, virtualizer, rows, lead, turns, running, jumped, follow, actions } = input;
  const dispatch = useChatStore((state) => state.dispatch);
  const [loading, setLoading] = useState<"older" | "jump" | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const anchor = useRef<Anchor | null>(null);
  // 과거 보기로 불러온 뒤 이동할 프롬프트 uuid
  const target = useRef<string | null>(null);

  // 바닥을 따라가는 중에만 창을 줄임 (읽는 중에 내용이 사라지지 않게)
  useEffect(() => {
    shouldTrim({ turnCount: turns.length, following: follow.following, running, jumped }) &&
      dispatch({ type: "local.trim", keep: TRIM_TO });
  }, [turns.length, follow.following, running, jumped, dispatch]);

  // 앞에 턴이 붙으면 보던 턴을 같은 화면 위치로 (불러온 묶음 맨 위로 튀지 않게)
  // 새 행은 추정 높이로 시작하고, 측정되며 바뀌는 높이는 가상 스크롤이 위쪽 항목 보정으로 맞춤
  useLayoutEffect(() => {
    const pending = anchor.current;
    const element = scrollRef.current;
    const index = pending ? rows.findIndex((row) => row.key === pending.key) : -1;
    const start = index >= 0 ? virtualizer.measurementsCache[index]?.start : undefined;
    pending && element && start !== undefined && (element.scrollTop = start + pending.delta);
    start !== undefined && (anchor.current = null);
  }, [rows, scrollRef, virtualizer]);

  // 과거 보기 창이 그려지면 고른 프롬프트로
  useLayoutEffect(() => {
    const uuid = target.current;
    const index = uuid ? turns.findIndex((turn) => turn.sourceId === uuid) : -1;
    index >= 0 && virtualizer.scrollToIndex(index + lead, { align: "start" });
    index >= 0 && (target.current = null);
  }, [turns, lead, virtualizer]);

  const loadOlder = useCallback((): void => {
    const element = scrollRef.current;
    // 상단 줄에 걸친 첫 턴 행 (경계 행이 상단이면 그 다음 턴)
    const top = element
      ? virtualizer.getVirtualItems().find((item) => rows[item.index]?.kind === "turn" && item.end > element.scrollTop)
      : undefined;
    anchor.current = top && element ? { key: String(top.key), delta: element.scrollTop - top.start } : null;
    follow.hold();
    setLoading("older");
    void (actions?.loadOlder() ?? Promise.resolve(false)).then((loaded) => {
      setLoading(null);
      loaded || (anchor.current = null);
    });
  }, [actions, follow, rows, scrollRef, virtualizer]);

  // 프롬프트 목록에서 고름: 창 안이면 바로, 밖이면 주변을 불러와 과거 보기
  const choosePrompt = useCallback(
    (prompt: PromptEntry): void => {
      const index = turns.findIndex((turn) => turn.sourceId === prompt.uuid);
      follow.hold();
      index >= 0 && virtualizer.scrollToIndex(index + lead, { align: "start" });
      index < 0 && (target.current = prompt.uuid);
      index < 0 && setLoading("jump");
      index < 0 &&
        void (actions?.jumpTo(prompt.uuid) ?? Promise.resolve(false)).then((jumpedTo) => {
          setLoading(null);
          jumpedTo || (target.current = null);
        });
    },
    [actions, follow, lead, turns, virtualizer],
  );

  // 최신 창으로: 과거 보기 전 창을 그대로 되돌리고 바닥부터
  const showLatest = useCallback((): void => {
    jumped && dispatch({ type: "local.restore" });
    follow.jump();
  }, [dispatch, follow, jumped]);

  const listPrompts = useCallback(
    (): Promise<readonly PromptEntry[]> => actions?.listPrompts() ?? Promise.resolve([]),
    [actions],
  );

  return {
    loading,
    listOpen,
    openList: () => setListOpen(true),
    closeList: () => setListOpen(false),
    loadOlder,
    choosePrompt,
    showLatest,
    listPrompts,
  };
};

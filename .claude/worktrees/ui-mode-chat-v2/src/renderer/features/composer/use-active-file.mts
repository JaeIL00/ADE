import { useCallback, useEffect, useMemo, useState } from "react";
import { type ActiveFileKind, type LineRange, imageTypeOf } from "#shared/domain/attachment.mts";
import { diffStateOf } from "../editor/diff-state.mts";
import { useEditorStore } from "../../stores/editor.mts";
import { useChatStore } from "../../stores/chat.mts";
import { sentFilePaths } from "./sent-files.mts";

// 입력창에 보이는 보고 있는 파일 (꺼져 있어도 칩은 남음). kind: 바이너리·너무 큰 파일은 보내지 않음
// sent: 이 대화에서 이미 보낸 파일 (칩은 남기고 보낼 때 담지 않음), focus: 에디터 커서·선택 줄
export type ActiveFile = {
  readonly path: string;
  readonly enabled: boolean;
  readonly kind: ActiveFileKind;
  readonly sent: boolean;
  readonly focus: LineRange | null;
};

// 에디터 탭 종류 → 보고 있는 파일 종류 (이미지는 Claude가 읽을 수 있음)
const kindOf = (path: string, tabKind: "text" | "binary" | "tooLarge"): ActiveFileKind =>
  tabKind === "text" ? "text" : tabKind === "binary" && imageTypeOf(path) !== null ? "image" : tabKind;

/**
 * 보고 있는 파일 제안: 에디터 활성 탭을 따라감 (diff 탭은 그 파일)
 * 기본은 보내지 않고, 칩을 눌러 고른 그 파일만 함께 보냄 — 턴이 끝나 자동으로 열린 검토 탭이 모르는 사이
 * 다음 메시지·새 대화에 붙어 가던 문제 (UX-AUDIT C3). 다른 파일로 바꾸면 다시 제안, 새 대화는 고른 것을 비움
 */
export const useActiveFile = () => {
  // 지금 없는 파일의 diff 탭(stage에도 작업 트리에도 없음)은 함께 보낼 파일이 아님 — 없는 경로를 Claude에게 보내지 않게 (MK)
  const path = useEditorStore((state) => {
    const tab = state.tabs.find((item) => item.key === state.active);
    // 새 파일 탭은 디스크에 없어 보낼 수 없음
    return tab && !tab.untitled && !(tab.diff && diffStateOf(tab.diff) === "missing") ? tab.path : null;
  });
  const tabKind = useEditorStore((state) => state.tabs.find((tab) => tab.key === state.active)?.kind ?? "text");
  // 함께 보내기로 고른 파일 (없으면 제안만)
  const [chosen, setChosen] = useState<string | null>(null);
  const enabled = path !== null && chosen === path;
  const toggle = useCallback(
    () => setChosen((current) => (current !== null && current === path ? null : path)),
    [path],
  );
  const empty = useChatStore((state) => state.turns.length === 0);
  useEffect(() => {
    empty && setChosen(null);
  }, [empty]);
  const kind = path === null ? "text" : kindOf(path, tabKind);
  const turns = useChatStore((state) => state.turns);
  const queued = useChatStore((state) => state.queued);
  const sentPaths = useMemo(() => sentFilePaths(turns, queued), [turns, queued]);
  // 텍스트 탭의 커서·선택 줄 (diff·이미지 탭은 그 파일 에디터의 커서가 아님)
  const focus = useEditorStore((state) =>
    path !== null && tabKind === "text" && state.cursor?.path === path ? (state.cursor.focus ?? null) : null,
  );
  // 이미 보낸 파일이라도 가리키는 줄이 있으면 다시 보냄 (그 줄을 묻는 것)
  const sent = path !== null && focus === null && sentPaths.has(path);
  const file: ActiveFile | null = path === null ? null : { path, enabled, kind, sent, focus };
  return { file, toggle, attached: enabled ? path : null, kind, sent, focus };
};

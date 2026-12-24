import { useCallback, useState } from "react";
import { type ActiveFileKind, imageTypeOf } from "#shared/domain/attachment.mts";
import { diffStateOf } from "../editor/diff-state.mts";
import { useEditorStore } from "../../stores/editor.mts";

// 입력창에 보이는 보고 있는 파일 (꺼져 있어도 칩은 남음). kind: 바이너리·너무 큰 파일은 보내지 않음
export type ActiveFile = { readonly path: string; readonly enabled: boolean; readonly kind: ActiveFileKind };

// 에디터 탭 종류 → 보고 있는 파일 종류 (이미지는 Claude가 읽을 수 있음)
const kindOf = (path: string, tabKind: "text" | "binary" | "tooLarge"): ActiveFileKind =>
  tabKind === "text" ? "text" : tabKind === "binary" && imageTypeOf(path) !== null ? "image" : tabKind;

/**
 * 보고 있는 파일 자동 첨부: 에디터 활성 탭을 따라감 (diff 탭은 그 파일)
 * 끄면 탭을 바꿔도 다시 켤 때까지 꺼진 상태
 */
export const useActiveFile = () => {
  // 지금 없는 파일의 diff 탭(stage에도 작업 트리에도 없음)은 함께 보낼 파일이 아님 — 없는 경로를 Claude에게 보내지 않게 (MK)
  const path = useEditorStore((state) => {
    const tab = state.tabs.find((item) => item.key === state.active);
    return tab && !(tab.diff && diffStateOf(tab.diff) === "missing") ? tab.path : null;
  });
  const tabKind = useEditorStore((state) => state.tabs.find((tab) => tab.key === state.active)?.kind ?? "text");
  const [enabled, setEnabled] = useState(true);
  const toggle = useCallback(() => setEnabled((current) => !current), []);
  const kind = path === null ? "text" : kindOf(path, tabKind);
  const file: ActiveFile | null = path === null ? null : { path, enabled, kind };
  return { file, toggle, attached: enabled ? path : null, kind };
};

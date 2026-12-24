import { useEffect, useRef, useState } from "react";
import type * as MonacoApi from "monaco-editor/editor/editor.api";
import type { Hunk } from "#shared/domain/git.mts";
import { hunkAtLine } from "./gutter.mts";

// hunk 동작 알약 상태: 담을 DOM(오버레이 위젯), 지금 보일 hunk, 알약 위쪽 화면 위치(px)
export type DiffHunkOverlay = {
  readonly node: HTMLElement;
  readonly hunk: Hunk | null;
  readonly top: number;
};

// 알약 높이: hunk 맨 위에 탭처럼 맞붙임 (바뀐 줄을 가리지 않고 앞 문맥 줄 끝을 조금 가림)
const PILL_SPACE = 22;
// hunk 밖으로 나간 뒤 알약을 거두기까지 (hunk 글자에서 오른쪽 위 알약으로 비스듬히 옮겨 가는 동안 사라지지 않게)
const HOVER_GRACE_MS = 300;

/**
 * hunk가 화면에서 시작하는 높이 (스크롤 전 좌표)
 * 인라인은 지운 줄이 추가 줄 위 뷰 존으로 붙으므로 그만큼 위, 순수 삭제는 앞 줄 아래 (-U0 기준)
 */
const hunkTopOf = (editor: MonacoApi.editor.ICodeEditor, hunk: Hunk, inline: boolean, lineHeight: number): number =>
  hunk.newLines === 0
    ? editor.getTopForLineNumber(Math.max(hunk.newStart, 1)) + (hunk.newStart > 0 ? lineHeight : 0)
    : editor.getTopForLineNumber(hunk.newStart) - (inline ? hunk.oldLines * lineHeight : 0);

/**
 * diff 탭 hunk 머리 동작 (목업 08): 마우스가 올라간 hunk, 없으면 커서가 있는 hunk에 알약을 띄움
 * 뷰 존은 글자 층 아래라 눌리지 않으므로 수정본 편집기의 오버레이 위젯에 둠 (거터 펼침과 같은 방식)
 * @param editor - Monaco diff 편집기 (마운트 전 null)
 * @param hunks - 작업 트리 비교의 hunk (없으면 알약 없음)
 * @param inline - 인라인 보기 (지운 줄이 수정본 편집기 안에 보임)
 */
export const useDiffHunkOverlay = (
  editor: MonacoApi.editor.IStandaloneDiffEditor | null,
  hunks: readonly Hunk[],
  inline: boolean,
  lineHeight: number,
): DiffHunkOverlay => {
  const [node] = useState(() => {
    const element = document.createElement("div");
    element.dataset["component"] = "DiffHunkOverlay";
    // 편집기 폭 전체에 걸친 높이 0 층: 알약은 이 안에서 오른쪽 끝에 붙음 (글자를 가리는 빈 상자 없음)
    Object.assign(element.style, { position: "absolute", top: "0", left: "0", width: "100%", height: "0" });
    return element;
  });
  const [mouseLine, setMouseLine] = useState<number | null>(null);
  const [cursorLine, setCursorLine] = useState<number | null>(null);
  const [scroll, setScroll] = useState(0);
  const hunksRef = useRef(hunks);
  useEffect(() => {
    hunksRef.current = hunks;
  }, [hunks]);

  // 오버레이 위젯 등록 + 마우스·커서·스크롤 추적 (좌우·인라인 전환해도 수정본 편집기는 그대로)
  useEffect(() => {
    const modified = editor?.getModifiedEditor();
    const widget: MonacoApi.editor.IOverlayWidget = {
      getId: () => "ade.diff-hunk-actions",
      getDomNode: () => node,
      getPosition: () => null,
    };
    modified?.addOverlayWidget(widget);
    // 알약 위(오버레이 위젯)는 줄 위치가 없으므로 그대로 둠. hunk 밖으로 나가면 잠시 뒤에 거둠
    const grace: { timer?: ReturnType<typeof setTimeout> } = {};
    const settle = (line: number | null): void => {
      clearTimeout(grace.timer);
      line !== null && hunkAtLine(hunksRef.current, line) !== null
        ? setMouseLine(line)
        : (grace.timer = setTimeout(() => setMouseLine(line), HOVER_GRACE_MS));
    };
    const move = modified?.onMouseMove((event) => {
      const line = event.target.position?.lineNumber;
      line === undefined ? clearTimeout(grace.timer) : settle(line);
    });
    const leave = modified?.onMouseLeave(() => settle(null));
    const cursor = modified?.onDidChangeCursorPosition((event) => setCursorLine(event.position.lineNumber));
    const scrolled = modified?.onDidScrollChange((event) => setScroll(event.scrollTop));
    return () => {
      clearTimeout(grace.timer);
      move?.dispose();
      leave?.dispose();
      cursor?.dispose();
      scrolled?.dispose();
      modified?.removeOverlayWidget(widget);
    };
  }, [editor, node]);

  const hunk =
    (mouseLine !== null ? hunkAtLine(hunks, mouseLine) : null) ??
    (cursorLine !== null ? hunkAtLine(hunks, cursorLine) : null);
  const modified = editor?.getModifiedEditor();
  const hunkTop = hunk && modified ? hunkTopOf(modified, hunk, inline, lineHeight) - scroll : 0;
  // 파일 맨 위 hunk는 위에 자리가 없어 hunk 첫 줄 위에 겹침
  const top = hunkTop >= PILL_SPACE ? hunkTop - PILL_SPACE : hunkTop;
  return { node, hunk, top };
};

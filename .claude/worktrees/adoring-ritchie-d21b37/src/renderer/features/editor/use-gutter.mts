import { useEffect, useRef } from "react";
import type * as MonacoApi from "monaco-editor/editor/editor.api";
import type { Hunk } from "#shared/domain/git.mts";
import { gutterMarks, hunkAtLine, peekAfterLine, removedLines } from "./gutter.mts";
import type { Monaco } from "./monaco-loader.mts";

export type MountedEditor = { readonly editor: MonacoApi.editor.IStandaloneCodeEditor; readonly monaco: Monaco };

// 펼침 영역 DOM: 이전 내용을 삭제 배경으로 (에디터와 같은 글꼴·줄 높이). 동작 줄 자리(한 줄)는 위에 비워 둠
const peekNode = ({ editor, monaco }: MountedEditor, lines: readonly string[], barSpace: boolean): HTMLElement => {
  const node = document.createElement("div");
  node.dataset["component"] = "HunkPeek";
  const lineHeight = editor.getOption(monaco.editor.EditorOption.lineHeight);
  node.style.paddingTop = barSpace ? `${lineHeight}px` : "0";
  const old = document.createElement("div");
  old.className = "bg-diff-del font-mono text-fg-secondary whitespace-pre";
  const font = editor.getOption(monaco.editor.EditorOption.fontInfo);
  old.style.fontSize = `${font.fontSize}px`;
  old.style.lineHeight = `${lineHeight}px`;
  // 뷰 존은 이미 글자 열에서 시작: 왼쪽 여백을 또 주면 이전 줄이 지금 줄보다 거터 폭만큼 밀려 보였음
  old.textContent = lines.join("\n");
  node.append(...(lines.length > 0 ? [old] : []));
  return node;
};

// 동작 줄 ("이 변경 stage", GT-15): 뷰 존은 글자 층 아래라 눌리지 않음 → 위 층의 오버레이 위젯으로 두고 존의 위치를 따라감
const stageBar = (
  { editor, monaco }: MountedEditor,
  onStage: () => void,
  onRevert: (() => void) | null,
): HTMLElement => {
  const bar = document.createElement("div");
  bar.dataset["component"] = "HunkStageBar";
  bar.className = "flex items-center gap-2 bg-surface-sunken font-ui text-caption text-fg-secondary";
  bar.style.position = "absolute";
  bar.style.height = `${editor.getOption(monaco.editor.EditorOption.lineHeight)}px`;
  bar.style.left = `${editor.getLayoutInfo().contentLeft}px`;
  bar.style.width = `${editor.getLayoutInfo().contentWidth}px`;
  const button = (component: string, label: string, title: string, className: string, onClick: () => void) => {
    const node = document.createElement("button");
    node.type = "button";
    node.dataset["component"] = component;
    node.textContent = label;
    node.title = title;
    node.className = `rounded-xs px-1 hover:bg-hover hover:underline ${className}`;
    node.addEventListener("click", onClick);
    return node;
  };
  bar.append(button("HunkStage", "이 변경 stage", "이 부분만 stage (나머지 변경은 그대로)", "text-accent", onStage));
  // 되돌리기는 파괴 동작이라 확인을 거침 (R3, 목업 08 Plain)
  onRevert &&
    bar.append(button("HunkRevert", "되돌리기", "이 부분의 변경을 버림 (확인 후)", "text-fg-secondary", onRevert));
  return bar;
};

/**
 * 거터 변경 표시 (GT-13): hunk → 줄 장식, 거터 클릭 → 이전 내용 인라인 펼침 (다시 클릭하면 접힘)
 */
export const useGutter = (
  mounted: MountedEditor | null,
  hunks: readonly Hunk[],
  // 펼친 hunk만 stage·되돌리기 (GT-15). 없으면 동작 줄 없이 이전 내용만
  onStageHunk?: (hunk: Hunk) => void,
  onRevertHunk?: (hunk: Hunk) => void,
): void => {
  const hunksRef = useRef(hunks);
  const stageRef = useRef(onStageHunk);
  stageRef.current = onStageHunk;
  const revertRef = useRef(onRevertHunk);
  revertRef.current = onRevertHunk;
  // 열린 펼침 (hunk 시작 줄로 식별) + 동작 줄 오버레이
  const zoneRef = useRef<{
    readonly id: string;
    readonly line: number;
    readonly overlay: MonacoApi.editor.IOverlayWidget | null;
  } | null>(null);

  const closeZone = (editor: MonacoApi.editor.ICodeEditor): void => {
    const zone = zoneRef.current;
    zone && editor.changeViewZones((accessor) => accessor.removeZone(zone.id));
    zone?.overlay && editor.removeOverlayWidget(zone.overlay);
    zoneRef.current = null;
  };

  // 장식 갱신 (hunk가 바뀌면 열린 펼침은 낡았으므로 닫음)
  useEffect(() => {
    hunksRef.current = hunks;
    const collection = mounted?.editor.createDecorationsCollection(
      gutterMarks(hunks).map((mark) => ({
        range: new mounted.monaco.Range(mark.startLine, 1, mark.endLine, 1),
        options: {
          isWholeLine: true,
          linesDecorationsClassName: mark.className,
        },
      })),
    );
    return () => {
      collection?.clear();
      mounted && closeZone(mounted.editor);
    };
  }, [mounted, hunks]);

  // 거터 클릭 → 펼침 토글
  useEffect(() => {
    const listener = mounted?.editor.onMouseDown((event) => {
      const line = event.target.position?.lineNumber;
      const hunk =
        event.target.type === mounted.monaco.editor.MouseTargetType.GUTTER_LINE_DECORATIONS && line !== undefined
          ? hunkAtLine(hunksRef.current, line)
          : null;
      const lines = hunk ? removedLines(hunk) : [];
      const stage = stageRef.current;
      const reopen = hunk !== null && zoneRef.current?.line !== hunk.newStart;
      hunk && closeZone(mounted.editor);
      // 추가만 한 hunk도 stage할 수 있게 동작 줄이 있으면 펼침 (이전 내용은 있을 때만)
      const revert = revertRef.current;
      const bar = reopen && stage ? stageBar(mounted, () => stage(hunk), revert ? () => revert(hunk) : null) : null;
      const overlay: MonacoApi.editor.IOverlayWidget | null = bar
        ? { getId: () => "ade.hunk-stage", getDomNode: () => bar, getPosition: () => null }
        : null;
      overlay && mounted.editor.addOverlayWidget(overlay);
      reopen &&
        (lines.length > 0 || stage) &&
        mounted.editor.changeViewZones((accessor) => {
          zoneRef.current = {
            line: hunk.newStart,
            overlay,
            id: accessor.addZone({
              afterLineNumber: peekAfterLine(hunk),
              heightInLines: lines.length + (bar ? 1 : 0),
              domNode: peekNode(mounted, lines, bar !== null),
              // 스크롤·줄 높이가 바뀌어도 동작 줄이 존 맨 위에 붙어 있게
              onDomNodeTop: (top) => {
                bar && (bar.style.top = `${top}px`);
              },
            }),
          };
        });
    });
    return () => listener?.dispose();
  }, [mounted]);
};

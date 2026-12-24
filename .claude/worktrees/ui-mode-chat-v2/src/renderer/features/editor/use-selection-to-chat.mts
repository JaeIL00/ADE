import { useEffect, useState } from "react";
import type * as MonacoApi from "monaco-editor/editor/editor.api";
import type { ProjectPath } from "#shared/domain/brand.mts";
import type { CodeSelection } from "#shared/domain/attachment.mts";
import { addSelectionToChat, useSelectionBridge } from "../../stores/selection-bridge.mts";
import { requestComposerFocus } from "../../stores/composer-focus.mts";
import type { MountedEditor } from "./use-gutter.mts";

// 떠 있는 "채팅에 첨부" 버튼 자리 (목업 04-09): 이 노드에 버튼을 그림, 누르면 첨부
export type SelectionFloat = { readonly node: HTMLElement; readonly onAttach: () => void };

// 다음 줄 첫 칸까지 잡힌 줄 단위 선택은 그 줄을 빼고 셈
export const lastLineOf = (selection: MonacoApi.IRange): number =>
  selection.endColumn === 1 && selection.endLineNumber > selection.startLineNumber
    ? selection.endLineNumber - 1
    : selection.endLineNumber;

/**
 * 떠 있는 버튼을 띄울 만한 선택 (목업 04-09 "1줄 이상"): 여러 줄이거나 한 줄 전체
 * 두 번 클릭한 낱말(이름 바꾸기·복사)마다 버튼이 뜨면 소음
 */
export const isFloatSelection = (
  selection: { readonly startLine: number; readonly endLine: number; readonly text: string },
  lineText: string,
): boolean =>
  selection.text.trim() !== "" &&
  (selection.endLine > selection.startLine || selection.text.trim() === lineText.trim());

/**
 * 선택 영역을 대화에 추가 (백로그 3·목업 04-09): 우클릭 메뉴 · ⌘L · 선택 끝 아래 떠 있는 버튼
 * ⌘L이 읽을 수 있게 포커스 동안 reader 등록. 첨부하면 입력창으로 포커스 (바로 이어 쓸 수 있게)
 * @returns 버튼을 보일 때 그 자리와 동작, 아니면 null
 */
export const useSelectionToChat = (mounted: MountedEditor | null, path: ProjectPath): SelectionFloat | null => {
  const selectionApi = useSelectionBridge.useApi();
  const [float, setFloat] = useState<SelectionFloat | null>(null);
  useEffect(() => {
    const editor = mounted?.editor;
    const monaco = mounted?.monaco;
    // 떠 있는 버튼: Monaco 콘텐츠 위젯 — 선택 끝 줄 아래(자리가 없으면 위), 위아래 8px 띄움(DS --space-4)
    const node = document.createElement("div");
    node.style.padding = "8px 0";
    // 띄운 여백은 코드 클릭을 막지 않음 (버튼만 받음)
    node.style.pointerEvents = "none";
    const anchor: { position: MonacoApi.IPosition | null } = { position: null };
    const widget: MonacoApi.editor.IContentWidget = {
      getId: () => "ade.selectionActions",
      getDomNode: () => node,
      getPosition: () =>
        anchor.position && monaco
          ? {
              position: anchor.position,
              preference: [
                monaco.editor.ContentWidgetPositionPreference.BELOW,
                monaco.editor.ContentWidgetPositionPreference.ABOVE,
              ],
            }
          : null,
    };
    editor?.addContentWidget(widget);
    const hide = (): void => {
      anchor.position = null;
      editor?.layoutContentWidget(widget);
      setFloat(null);
    };
    // 빈 선택이면 null
    const read = (): CodeSelection | null => {
      const selection = editor?.getSelection();
      const model = editor?.getModel();
      return selection && model && !selection.isEmpty()
        ? {
            path,
            startLine: selection.startLineNumber,
            endLine: lastLineOf(selection),
            text: model.getValueInRange(selection),
          }
        : null;
    };
    const attach = (): void => {
      const selection = read();
      selection && addSelectionToChat(selection);
      selection && requestComposerFocus();
      hide();
    };
    const action = editor?.addAction({
      id: "ade.addSelectionToChat",
      label: "선택 영역을 채팅에 첨부",
      contextMenuGroupId: "navigation",
      contextMenuOrder: 0,
      precondition: "editorHasSelection",
      run: attach,
    });

    const show = (): void => {
      const current = read();
      const model = editor?.getModel();
      const eligible =
        current !== null && model ? isFloatSelection(current, model.getLineContent(current.startLine)) : false;
      // 선택 끝 줄의 오른쪽 끝 기준 (목업 04-09)
      anchor.position =
        eligible && current && model
          ? { lineNumber: current.endLine, column: model.getLineMaxColumn(current.endLine) }
          : null;
      editor?.layoutContentWidget(widget);
      setFloat(eligible ? { node, onAttach: attach } : null);
    };
    // 끄는 동안은 숨기고 놓으면 띄움 (드래그 중에 따라다니면 코드를 가림)
    const pointer = { dragging: false };
    const pressed = editor?.onMouseDown((event) => {
      // 버튼 자체를 누른 것은 제외 (누르기 전에 사라지면 클릭이 닿지 않음)
      const onWidget = monaco !== undefined && event.target.type === monaco.editor.MouseTargetType.CONTENT_WIDGET;
      pointer.dragging = !onWidget;
      onWidget || hide();
    });
    const released = (): void => {
      pointer.dragging && requestAnimationFrame(show);
      pointer.dragging = false;
    };
    window.addEventListener("mouseup", released);
    // 키보드 선택(⇧+화살표)에도 표시, 선택이 비면(입력·클릭) 사라짐
    const selectionChange = editor?.onDidChangeCursorSelection((event) => {
      event.selection.isEmpty() ? hide() : !pointer.dragging && event.source === "keyboard" && show();
    });
    // 스크롤·Esc·포커스가 떠나면 사라짐 (선택은 그대로)
    const scroll = editor?.onDidScrollChange((event) => void (event.scrollTopChanged && hide()));
    const escape = editor?.onKeyDown((event) => void (monaco && event.keyCode === monaco.KeyCode.Escape && hide()));
    const widgetBlur = editor?.onDidBlurEditorWidget(hide);

    const register = (): void => selectionApi.setState({ reader: read });
    // 다른 에디터가 등록했으면 건드리지 않음
    const unregister = (): void => {
      selectionApi.getState().reader === read && selectionApi.setState({ reader: null });
    };
    editor?.hasTextFocus() && register();
    const focus = editor?.onDidFocusEditorText(register);
    const blur = editor?.onDidBlurEditorText(unregister);
    return () => {
      action?.dispose();
      focus?.dispose();
      blur?.dispose();
      pressed?.dispose();
      selectionChange?.dispose();
      scroll?.dispose();
      escape?.dispose();
      widgetBlur?.dispose();
      window.removeEventListener("mouseup", released);
      editor?.removeContentWidget(widget);
      setFloat(null);
      unregister();
    };
  }, [mounted, path, selectionApi]);
  return float;
};

import { useRef, useState } from "react";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { Segmented } from "../../components/ui/Segmented.tsx";
import { Kbd } from "../../components/ui/Kbd.tsx";
import { Markdown } from "../chat/Markdown.tsx";
import { type SourceBlock, blockAt } from "../chat/markdown-blocks.mts";
import { type MonacoModel, useModelText } from "./use-model-text.mts";
import { usePreviewSync } from "./use-preview-sync.mts";

export type MarkdownView = "source" | "split" | "preview";

// 분할이 가능한 최소 폭 (목업 04-07: 각 칸 최소 280px). 좁으면 소스 ↔ 미리보기만
export const SPLIT_MIN_WIDTH = 560;

/**
 * 보이는 보기 방식: 좁아서 분할할 수 없으면 소스로
 * @param chosen - 고른 방식 (없으면 미리보기 — 블록을 눌러 그 자리에서 고침)
 */
export const effectiveView = (chosen: MarkdownView | undefined, wide: boolean): MarkdownView =>
  chosen === undefined ? "preview" : chosen === "split" && !wide ? "source" : chosen;

// ⌘⇧V 순환: 넓으면 소스 → 분할 → 미리보기, 좁으면 소스 ↔ 미리보기
export const nextView = (view: MarkdownView, wide: boolean): MarkdownView =>
  wide
    ? view === "source"
      ? "split"
      : view === "split"
        ? "preview"
        : "source"
    : view === "source"
      ? "preview"
      : "source";

// 마크다운 파일인지 (미리보기 전환을 보일 탭)
export const isMarkdownPath = (path: string): boolean => /\.(md|markdown|mdx)$/i.test(path);

const VIEW_OPTIONS = [
  { value: "source", label: "소스" },
  { value: "split", label: "분할" },
  { value: "preview", label: "미리보기" },
] as const;

type ViewSwitchProps = {
  readonly view: MarkdownView;
  readonly onViewChange: (view: MarkdownView) => void;
  // 좁아서 분할을 고를 수 없음 (툴팁으로 이유)
  readonly splitDisabled?: boolean;
  // 읽기 프로그램 이름의 파일 종류 (마크다운·SVG)
  readonly kind?: string;
};

// 보기 방식 전환: ⌘⇧V 키캡 + 소스 / 분할 / 미리보기 (도구 막대 또는 이미지 막대 끝)
export const ViewSwitch: React.FC<ViewSwitchProps> = ({
  view,
  onViewChange,
  splitDisabled = false,
  kind = "마크다운",
}) => (
  <>
    <Kbd shortcut="editor.markdownPreview" />
    <Segmented
      label={`${kind} 보기 방식`}
      value={view}
      onValueChange={onViewChange}
      options={VIEW_OPTIONS.map((option) => ({ ...option, disabled: option.value === "split" && splitDisabled }))}
    />
  </>
);

// 마크다운·SVG 탭 상단 도구 막대 (diff 도구 막대와 같은 자리·모양)
export const MarkdownToolbar: React.FC<ViewSwitchProps> = (props) => (
  <div
    data-component="MarkdownToolbar"
    className="flex h-bar-md shrink-0 items-center justify-end gap-2 px-inset-panel text-caption text-fg-secondary"
  >
    <ViewSwitch {...props} />
  </div>
);

// 고치는 중인 블록 (원문 줄 범위 + 입력 중 글)
type Editing = SourceBlock & { readonly draft: string };

// 누르면 블록 편집 대신 원래 동작 (링크·복사 버튼·체크박스)
const INTERACTIVE = "a, button, input, textarea, select";

/**
 * 마크다운 미리보기: 열린 모델의 지금 본문(저장 안 한 편집 포함)을 대화와 같은 마크다운으로
 * editable이면 블록을 누를 때 그 블록만 원문 입력칸으로 바꿔 고침 (모델에 바로 반영 → 저장·되돌리기는 편집기와 같음)
 * @param fallback - 모델이 아직 없을 때 쓸 디스크 내용
 */
export const MarkdownPreview: React.FC<{
  readonly path: ProjectPath;
  readonly fallback: string;
  // 블록을 두 번 누르면 그 소스 줄로 (목업 04-07)
  readonly onRevealLine?: (line: number) => void;
  // 분할 보기: 편집기 스크롤을 따라가고 커서 블록을 강조 (목업 04-07)
  readonly syncWithEditor?: boolean;
  // 미리보기만 볼 때: 블록을 눌러 그 자리에서 고침
  readonly editable?: boolean;
}> = ({ path, fallback, onRevealLine, syncWithEditor = false, editable = false }) => {
  const modelRef = useRef<MonacoModel | null>(null);
  const text = useModelText(path, fallback, modelRef);
  const rootRef = useRef<HTMLDivElement>(null);
  usePreviewSync(rootRef, path, syncWithEditor, text);
  const [editing, setEditing] = useState<Editing | null>(null);

  // 블록 편집 시작: 디바운스된 text 대신 모델의 지금 본문 기준 (방금 고친 줄 번호와 맞도록)
  const startEdit = (line: number): void => {
    const model = modelRef.current;
    const block = model ? blockAt(model.getValue(), line) : null;
    setEditing(block && { ...block, draft: block.source });
  };

  // 입력마다 블록 줄 범위를 모델에서 바꿈
  const changeDraft = (draft: string): void => {
    const model = modelRef.current;
    const end = editing ? editing.start + editing.count - 1 : 0;
    editing &&
      model &&
      model.pushEditOperations(
        [],
        [
          {
            range: {
              startLineNumber: editing.start,
              startColumn: 1,
              endLineNumber: end,
              endColumn: model.getLineMaxColumn(end),
            },
            text: draft,
          },
        ],
        () => null,
      );
    editing && model && setEditing({ ...editing, count: draft.split("\n").length, draft });
  };

  const stopEdit = (): void => {
    setEditing(null);
    rootRef.current?.focus();
  };

  return (
    <div
      ref={rootRef}
      data-component="MarkdownPreview"
      tabIndex={0}
      aria-label={`${path.split("/").at(-1) ?? path} 미리보기`}
      title={editable ? "블록을 누르면 그 자리에서 고침" : onRevealLine ? "두 번 누르면 그 소스 줄로 이동" : undefined}
      onClick={(event) => {
        const target = event.target as HTMLElement;
        const block = target.closest("[data-source-line]");
        const selecting = !(window.getSelection()?.isCollapsed ?? true);
        const skip = !editable || selecting || target.closest(INTERACTIVE) !== null;
        // 블록 밖(여백)을 누르면 편집 끝
        !skip && (block ? startEdit(Number(block.getAttribute("data-source-line"))) : setEditing(null));
      }}
      onDoubleClick={(event) => {
        const block = (event.target as HTMLElement).closest("[data-source-line]");
        const line = Number(block?.getAttribute("data-source-line"));
        !editable && line > 0 && onRevealLine?.(line);
      }}
      className="min-h-0 flex-1 overflow-y-auto bg-surface px-inset-content py-stack-md focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
    >
      {editing ? (
        <>
          <Markdown text={editing.before} sourceLines variant="document" />
          <textarea
            aria-label={`${editing.start}번 줄부터 원문 고치기`}
            // 누르자마자 그 블록 원문을 입력
            autoFocus
            spellCheck={false}
            value={editing.draft}
            onChange={(event) => changeDraft(event.target.value)}
            // 미리보기 안을 눌렀으면 그쪽 onClick이 다음 블록을 정함, 밖으로 나가면 편집 끝
            onBlur={(event) => !rootRef.current?.contains(event.relatedTarget) && setEditing(null)}
            onKeyDown={(event) => event.key === "Escape" && (event.preventDefault(), stopEdit())}
            className="my-2 field-sizing-content w-full resize-none rounded-md border border-separator-strong bg-surface-raised px-2 py-1 font-mono text-code text-fg focus-visible:outline-2 focus-visible:outline-accent"
          />
          <Markdown text={editing.after} sourceLines firstLine={editing.start + editing.count} variant="document" />
        </>
      ) : (
        <Markdown text={text} sourceLines={onRevealLine !== undefined || editable} variant="document" />
      )}
    </div>
  );
};

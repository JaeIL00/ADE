import { useRef } from "react";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { Segmented } from "../../components/ui/Segmented.tsx";
import { Kbd } from "../../components/ui/Kbd.tsx";
import { Markdown } from "../chat/Markdown.tsx";
import { useModelText } from "./use-model-text.mts";
import { usePreviewSync } from "./use-preview-sync.mts";

export type MarkdownView = "source" | "split" | "preview";

// 분할이 가능한 최소 폭 (목업 04-07: 각 칸 최소 280px). 좁으면 소스 ↔ 미리보기만
export const SPLIT_MIN_WIDTH = 560;

/**
 * 보이는 보기 방식: 좁아서 분할할 수 없으면 소스로
 * @param chosen - 고른 방식 (없으면 넓을 때 분할, 좁을 때 소스 — 목업 04-07 기본 분할)
 */
export const effectiveView = (chosen: MarkdownView | undefined, wide: boolean): MarkdownView =>
  chosen === undefined ? (wide ? "split" : "source") : chosen === "split" && !wide ? "source" : chosen;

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

/**
 * 마크다운 미리보기: 열린 모델의 지금 본문(저장 안 한 편집 포함)을 대화와 같은 마크다운으로
 * @param fallback - 모델이 아직 없을 때 쓸 디스크 내용
 */
export const MarkdownPreview: React.FC<{
  readonly path: ProjectPath;
  readonly fallback: string;
  // 블록을 두 번 누르면 그 소스 줄로 (목업 04-07)
  readonly onRevealLine?: (line: number) => void;
  // 분할 보기: 편집기 스크롤을 따라가고 커서 블록을 강조 (목업 04-07)
  readonly syncWithEditor?: boolean;
}> = ({ path, fallback, onRevealLine, syncWithEditor = false }) => {
  const text = useModelText(path, fallback);
  const rootRef = useRef<HTMLDivElement>(null);
  usePreviewSync(rootRef, path, syncWithEditor, text);
  return (
    <div
      ref={rootRef}
      data-component="MarkdownPreview"
      tabIndex={0}
      aria-label={`${path.split("/").at(-1) ?? path} 미리보기`}
      title={onRevealLine ? "두 번 누르면 그 소스 줄로 이동" : undefined}
      onDoubleClick={(event) => {
        const block = (event.target as HTMLElement).closest("[data-source-line]");
        const line = Number(block?.getAttribute("data-source-line"));
        line > 0 && onRevealLine?.(line);
      }}
      className="min-h-0 flex-1 overflow-y-auto bg-surface px-inset-content py-stack-md focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
    >
      <Markdown text={text} sourceLines={onRevealLine !== undefined} variant="document" />
    </div>
  );
};

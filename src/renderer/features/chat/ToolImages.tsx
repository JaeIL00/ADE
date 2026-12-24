import { memo, useMemo, useRef, useState } from "react";
import type { Attachment } from "#shared/domain/attachment.mts";
import type { ChatTool } from "../../stores/chat.mts";
import { AttachmentPreview } from "../composer/AttachmentPreview.tsx";

// 접힌 묶음에서 보일 축소본 수 (나머지는 +N)
export const COLLAPSED_IMAGE_LIMIT = 6;

type ToolImagesProps = { readonly tools: readonly ChatTool[]; readonly limit?: number };

// 결과가 같으면 다시 그리지 않음 (부르는 쪽이 도구 배열을 매번 새로 만들어도 큰 data URL을 다시 만들지 않게)
const sameResults = (prev: ToolImagesProps, next: ToolImagesProps): boolean =>
  prev.limit === next.limit &&
  prev.tools.length === next.tools.length &&
  prev.tools.every((tool, index) => tool.result === next.tools[index]?.result);

// 도구 결과 이미지 → 미리보기 시트가 쓰는 첨부 모양 (크기는 base64 길이로 어림)
export const toolImagesOf = (tools: readonly ChatTool[]): readonly Extract<Attachment, { kind: "image" }>[] =>
  tools.flatMap((tool) =>
    (tool.result?.images ?? []).map((image, index, all) => ({
      kind: "image" as const,
      id: `${tool.toolUseId}:${index}`,
      name: all.length > 1 ? `이미지 ${index + 1}` : "이미지",
      mediaType: image.mediaType,
      data: image.data,
      size: Math.floor((image.data.length * 3) / 4),
    })),
  );

/**
 * 도구 결과 이미지 축소본 줄 (스크린샷·이미지 Read): 누르면 원본 미리보기, ←/→ 이전·다음
 * @param tools - 이미지를 모을 도구 (결과가 없거나 이미지가 없으면 아무것도 안 그림)
 */
export const ToolImages = memo<ToolImagesProps>(({ tools, limit }) => {
  const images = useMemo(() => toolImagesOf(tools), [tools]);
  const [preview, setPreview] = useState<number | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const shown = limit === undefined ? images : images.slice(-limit);
  const hidden = images.length - shown.length;
  const open = (index: number): void => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setPreview(index);
  };
  return images.length > 0 ? (
    <div data-component="ToolImages" className="flex flex-col">
      <ul aria-label="도구 결과 이미지" className="flex flex-wrap items-end gap-2">
        {hidden > 0 && (
          <li>
            <button
              type="button"
              aria-label={`이전 이미지 ${hidden}개 보기`}
              onClick={() => open(0)}
              className="flex h-(--tool-image-h) items-center rounded-lg border border-separator bg-surface-sunken px-4 text-callout text-fg-secondary hover:bg-hover"
            >
              +{hidden}
            </button>
          </li>
        )}
        {shown.map((image, index) => (
          <li key={image.id}>
            <button
              type="button"
              data-tool-image
              aria-label={`${image.name} 크게 보기`}
              onClick={() => open(hidden + index)}
              className="flex h-(--tool-image-h) max-w-(--tool-image-max-w) overflow-hidden rounded-lg border border-separator bg-surface-sunken hover:border-separator-strong"
            >
              <img
                src={`data:${image.mediaType};base64,${image.data}`}
                alt=""
                decoding="async"
                loading="lazy"
                className="h-full w-auto object-cover"
              />
            </button>
          </li>
        ))}
      </ul>
      <AttachmentPreview items={images} index={preview} onIndexChange={setPreview} mode="sent" finalFocus={opener} />
    </div>
  ) : null;
}, sameResults);
ToolImages.displayName = "ToolImages";

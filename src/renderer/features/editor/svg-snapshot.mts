import type { Attachment } from "#shared/domain/attachment.mts";
import { withThumbnail } from "../composer/image-thumbnail.mts";
import { svgDataUrlOf, svgSizeOf } from "./svg-preview.mts";

// 그림 첨부 긴 변 상한 (레티나 2배로 그리되 너무 큰 그림은 줄임)
const SNAPSHOT_MAX = 1024;
// 크기를 알 수 없는 SVG의 기본 크기 (img 기본값과 같은 비율)
const FALLBACK = { width: 300, height: 150 };

// data URL → 이미지 요소 (디코드 실패하면 null)
const loadImage = (src: string): Promise<HTMLImageElement | null> =>
  new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });

/**
 * SVG 본문 → PNG 이미지 첨부 (목업 04-06 "채팅에 첨부": 소스는 보고 있는 파일로 이미 함께 가므로 그림을 보냄)
 * @param name - SVG 파일 이름 (첨부 이름은 "이름.png")
 * @returns 그릴 수 없으면 null
 */
export const svgSnapshotAttachment = async (text: string, name: string): Promise<Attachment | null> => {
  const size = svgSizeOf(text) ?? FALLBACK;
  const scale = Math.min(2, SNAPSHOT_MAX / Math.max(size.width, size.height, 1));
  const image = await loadImage(svgDataUrlOf(text));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(size.width * scale));
  canvas.height = Math.max(1, Math.round(size.height * scale));
  const context = image ? canvas.getContext("2d") : null;
  context && image && context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const data = context ? (canvas.toDataURL("image/png").split(",")[1] ?? "") : "";
  return data
    ? withThumbnail({
        kind: "image",
        id: crypto.randomUUID(),
        name: `${name}.png`,
        mediaType: "image/png",
        data,
        size: Math.round((data.length * 3) / 4),
      })
    : null;
};

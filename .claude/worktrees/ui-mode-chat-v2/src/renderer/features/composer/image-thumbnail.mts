import type { Attachment, ImageThumbnail } from "#shared/domain/attachment.mts";

// 축소본 긴 변: 64px 타일의 레티나 2배 + 보낸 메시지 미리보기 여유
const THUMBNAIL_MAX = 256;
const THUMBNAIL_QUALITY = 0.8;

// base64 → Blob (data: URL fetch는 CSP에 막힐 수 있어 직접 디코드)
const blobOf = (mediaType: string, data: string): Blob =>
  new Blob([Uint8Array.from(atob(data), (char) => char.charCodeAt(0))], { type: mediaType });

// 긴 변을 THUMBNAIL_MAX로 줄여 그림 (투명 배경 유지를 위해 webp)
const drawScaled = (bitmap: ImageBitmap): ImageThumbnail | null => {
  const scale = Math.min(1, THUMBNAIL_MAX / Math.max(bitmap.width, bitmap.height, 1));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  context?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return context
    ? { url: canvas.toDataURL("image/webp", THUMBNAIL_QUALITY), width: bitmap.width, height: bitmap.height }
    : null;
};

// 이미지 → 축소본 (디코드 실패하면 null)
const makeThumbnail = async (mediaType: string, data: string): Promise<ImageThumbnail | null> => {
  const bitmap = await createImageBitmap(blobOf(mediaType, data)).catch(() => null);
  const thumbnail = bitmap ? drawScaled(bitmap) : null;
  bitmap?.close();
  return thumbnail;
};

/**
 * 이미지 첨부에 축소본을 붙임 (원본 base64를 타일마다 DOM에 넣지 않게, 첨부할 때 한 번)
 * @returns 이미지가 아니거나 실패하면 그대로
 */
export const withThumbnail = async (attachment: Attachment): Promise<Attachment> => {
  const thumbnail =
    attachment.kind === "image" && !attachment.thumbnail
      ? await makeThumbnail(attachment.mediaType, attachment.data)
      : null;
  return attachment.kind === "image" && thumbnail ? { ...attachment, thumbnail } : attachment;
};

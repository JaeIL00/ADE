import type { ProjectPath } from "#shared/domain/brand.mts";
import { addAttachmentToChat } from "../../stores/selection-bridge.mts";
import { requestComposerFocus } from "../../stores/composer-focus.mts";
import { svgSnapshotAttachment } from "./svg-snapshot.mts";
import { formatBytes } from "#shared/domain/attachment.mts";
import { ImageCanvas } from "./ImageViewer.tsx";
import { svgDataUrlOf, svgSizeOf, svgViewBoxOf } from "./svg-preview.mts";
import { useModelText } from "./use-model-text.mts";

// 정보 바: viewBox 크기 · 형식 · 크기 (목업 04-06 "svg는 viewBox 크기")
const describeSvg = (text: string): string => {
  const box = svgViewBoxOf(text);
  return [box ? `viewBox ${box.width} × ${box.height}` : null, "SVG", formatBytes(new Blob([text]).size)]
    .filter(Boolean)
    .join(" · ");
};

/**
 * SVG 미리보기 (ED-04, 목업 04-06): 열린 모델의 지금 본문(저장 안 한 편집 포함)을 그림으로 — 고치는 대로 다시 그림
 * @param fallback - 모델이 아직 없을 때 쓸 디스크 내용
 */
export const SvgPreview: React.FC<{
  readonly path: ProjectPath;
  readonly fallback: string;
  // 막대 맨 끝 (미리보기만 볼 때 보기 방식 전환을 같은 막대에)
  readonly trailing?: React.ReactNode;
}> = ({ path, fallback, trailing }) => {
  const text = useModelText(path, fallback);
  const name = path.split("/").at(-1) ?? path;
  // 소스는 "보고 있는 파일"로 이미 함께 가므로 지금 그림을 PNG로 첨부 (Claude가 결과 모양을 보게)
  const attachSnapshot = (): void => {
    void svgSnapshotAttachment(text, name).then((attachment) => {
      attachment && addAttachmentToChat(attachment);
      attachment && requestComposerFocus();
    });
  };
  return (
    <ImageCanvas
      src={svgDataUrlOf(text)}
      alt={`${name} 미리보기`}
      intrinsic={svgSizeOf(text)}
      describe={() => describeSvg(text)}
      errorText="SVG를 그릴 수 없습니다. 소스의 문법을 확인하세요."
      onAttach={attachSnapshot}
      attachLabel="그림으로 채팅에 첨부"
      trailing={trailing}
    />
  );
};

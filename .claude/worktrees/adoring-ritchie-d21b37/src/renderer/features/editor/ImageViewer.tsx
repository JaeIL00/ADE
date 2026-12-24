import { useEffect, useRef, useState } from "react";
import { formatBytes } from "#shared/domain/attachment.mts";
import { imageUrlOf } from "#shared/domain/image-file.mts";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "../../components/ui/Menu.tsx";
import type { EditorTab } from "../../stores/editor.mts";
import { attachFileToChat } from "../../stores/selection-bridge.mts";
import { ZOOM_MAX, ZOOM_MIN, ZOOM_PRESETS, fitScale, stepZoom, zoomText } from "./image-zoom.mts";

// 맞춤 또는 배율 (1 = 실제 크기)
type Zoom = "fit" | number;

type Size = { readonly width: number; readonly height: number };


// 형식 (확장자, 정보 바)
const formatOf = (path: string): string | null => {
  const extension = path.split(".").at(-1);
  return extension && extension !== path ? extension.toUpperCase() : null;
};

// 영역 크기 (맞춤 배율·표시용)
const useBoxSize = (ref: React.RefObject<HTMLDivElement | null>): Size => {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  useEffect(() => {
    const node = ref.current;
    const observer = new ResizeObserver(([entry]) => {
      entry && setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    node && observer.observe(node);
    return () => observer.disconnect();
  }, [ref]);
  return size;
};

type ImageCanvasProps = {
  readonly src: string;
  readonly alt: string;
  // 정보 바 글 (그린 크기를 알면 함께 — 해상도 표시용)
  readonly describe: (natural: Size | null) => string;
  // 그릴 크기를 미리 아는 경우 (SVG: width·height·viewBox — 이미지 요소가 알려 주는 크기는 0일 수 있음)
  readonly intrinsic?: Size | null;
  readonly errorText: string;
  // 채팅에 첨부 (목업 04-06: 정보 오른쪽, 확대 캡슐 앞)
  readonly onAttach?: () => void;
  readonly attachLabel?: string;
  // 막대 맨 끝 (SVG 미리보기: 보기 방식 전환 — 막대를 두 줄로 쌓지 않게)
  readonly trailing?: React.ReactNode;
};

/**
 * 확대·맞춤이 되는 그림 영역 (이미지 파일·SVG 미리보기 공용): 정보 바 + 확대 캡슐(− · 배율 메뉴 · +), 핀치·⌥+스크롤로 확대
 * 투명 부분은 체커보드, 경계 1px + 그림자. ⌘+·⌘−는 앱 전체 확대 메뉴가 먼저 받으므로 쓰지 않음
 */
export const ImageCanvas: React.FC<ImageCanvasProps> = ({
  src,
  alt,
  describe,
  intrinsic = null,
  errorText,
  onAttach,
  attachLabel = "채팅에 첨부",
  trailing,
}) => {
  const [zoom, setZoom] = useState<Zoom>("fit");
  const [loaded, setLoaded] = useState<Size | null>(null);
  // 실패는 그 주소에만 (SVG를 고치면 주소가 바뀌어 다시 그려 봄)
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = failedSrc === src;
  const boxRef = useRef<HTMLDivElement>(null);
  const box = useBoxSize(boxRef);
  const natural = intrinsic ?? (loaded && loaded.width > 0 && loaded.height > 0 ? loaded : null);
  const fit = natural ? fitScale(natural, box) : 1;
  const scale = zoom === "fit" ? fit : zoom;

  // 트랙패드 핀치(⌃가 붙은 휠)·⌥+스크롤 → 확대·축소 (페이지 스크롤로 새지 않게 수동 리스너)
  const scaleRef = useRef(scale);
  useEffect(() => {
    scaleRef.current = scale;
  }, [scale]);
  useEffect(() => {
    const node = boxRef.current;
    const onWheel = (event: WheelEvent): void => {
      const zooming = event.ctrlKey || event.altKey;
      zooming && event.preventDefault();
      zooming && setZoom(stepZoom(scaleRef.current, event.deltaY < 0 ? 1 : -1));
    };
    node?.addEventListener("wheel", onWheel, { passive: false });
    return () => node?.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div data-component="ImageViewer" className="flex min-h-0 flex-1 flex-col">
      {/* diff·마크다운 도구 막대와 같은 자리·모양 */}
      <div className="flex h-bar-md shrink-0 items-center gap-2 px-inset-panel text-caption text-fg-secondary">
        <span data-component="ImageInfo" className="min-w-0 flex-1 truncate numeric">
          {describe(natural)}
        </span>
        {onAttach && <IconButton icon="attach" label={attachLabel} onClick={onAttach} />}
        <div data-component="ImageZoom" role="group" aria-label="확대" className="flex items-center">
          <IconButton
            icon="zoomOut"
            label="축소"
            disabled={scale <= ZOOM_MIN}
            onClick={() => setZoom(stepZoom(scale, -1))}
          />
          <Menu>
            <MenuTrigger
              aria-label={`배율 ${zoomText(scale)}${zoom === "fit" ? " (맞춤)" : ""}`}
              className="flex h-control-sm min-w-(--zoom-label-w) items-center justify-center rounded-md px-2 text-caption text-fg numeric hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent data-popup-open:bg-pressed"
            >
              {zoomText(scale)}
            </MenuTrigger>
            <MenuContent align="end">
              {ZOOM_PRESETS.map((preset) => (
                <MenuItem key={preset} onClick={() => setZoom(preset)}>
                  {zoomText(preset)}
                </MenuItem>
              ))}
              <MenuSeparator />
              <MenuItem onClick={() => setZoom("fit")}>맞춤</MenuItem>
              <MenuItem onClick={() => setZoom(1)}>실제 크기</MenuItem>
            </MenuContent>
          </Menu>
          <IconButton
            icon="zoomIn"
            label="확대"
            disabled={scale >= ZOOM_MAX}
            onClick={() => setZoom(stepZoom(scale, 1))}
          />
        </div>
        {trailing}
      </div>
      <div ref={boxRef} className="flex min-h-0 flex-1 overflow-auto bg-surface p-inset-content">
        {failed ? (
          <p className="m-auto text-callout text-fg-secondary">{errorText}</p>
        ) : (
          // m-auto: 작으면 가운데, 크면 스크롤 (justify-center는 넘칠 때 왼쪽이 잘림)
          <img
            src={src}
            alt={alt}
            draggable={false}
            onLoad={(event) =>
              setLoaded({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })
            }
            onError={() => setFailedSrc(src)}
            style={natural ? { width: natural.width * scale, height: natural.height * scale } : undefined}
            className="m-auto shrink-0 bg-checkerboard elevation-md outline-1 outline-separator"
          />
        )}
      </div>
    </div>
  );
};

/**
 * 이미지 미리보기 (ED-04, 목업 04-06): 정보(해상도 · 형식 · 크기)
 * 파일은 Main의 ade-file:// 프로토콜이 열린 프로젝트 안 이미지만 제공
 */
export const ImageViewer: React.FC<{ readonly tab: EditorTab; readonly root: string }> = ({ tab, root }) => (
  <ImageCanvas
    onAttach={() => attachFileToChat(tab.path)}
    src={imageUrlOf(`${root}/${tab.path}`)}
    alt={tab.path.split("/").at(-1) ?? tab.path}
    errorText="이미지를 표시할 수 없습니다."
    describe={(natural) =>
      [
        natural ? `${natural.width} × ${natural.height}` : null,
        formatOf(tab.path),
        tab.size !== null ? formatBytes(tab.size) : null,
      ]
        .filter(Boolean)
        .join(" · ")
    }
  />
);

import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { splitTipPosition, type TipPosition } from "../../components/layout/split-size.mts";
import { splitterKeyDelta } from "../../components/layout/splitter-keys.mts";
import { cn } from "../../lib/cn.mts";
import { OVERLAY_H, OVERLAY_W, dragOverlaySize, overlaySizeText } from "./preview-model.mts";

type Bounds = { readonly min: number; readonly max: number };

type OverlayResizeHandleProps = {
  readonly dock: "right" | "bottom";
  // 지금 그린 폭(오른쪽 붙음)·높이(아래 붙음), px
  readonly size: number;
  readonly bounds: Bounds;
  // 높이 툴팁을 칸 비율(%)로 보이고 기본 높이를 px로 바꾸는 데 씀
  readonly paneHeight: number;
  // 끄는 동안 크기 (null = 끝남) — 저장하지 않고 그리기만
  readonly onPreview: (px: number | null) => void;
  // 저장 · animate는 더블클릭 복원처럼 크기가 한 번에 바뀔 때만 (끄는 동안은 포인터 그대로, V2 3.7)
  readonly onCommit: (px: number, animate: boolean) => void;
};

type Drag = { readonly pos: number; readonly start: number; readonly px: number };

/**
 * 겹친 대화 왼쪽(아래 붙음이면 위) 가장자리 크기 핸들 (DS 10.5 Splitter 패턴, 목업 25-02·25-03)
 * 히트 6px, hover 150ms 뒤 캡슐, 끄는 동안 accent 선 + 크기 툴팁, 방향키 16·64px, 더블클릭 기본값
 */
export const OverlayResizeHandle: React.FC<OverlayResizeHandleProps> = ({
  dock,
  size,
  bounds,
  paneHeight,
  onPreview,
  onCommit,
}) => {
  const right = dock === "right";
  const drag = useRef<Drag | null>(null);
  const [tip, setTip] = useState<(TipPosition & { readonly text: string }) | null>(null);
  const sizeText = (px: number): string =>
    right
      ? overlaySizeText(px, "width", bounds)
      : overlaySizeText((px / paneHeight) * 100, "height", {
          min: (bounds.min / paneHeight) * 100,
          max: (bounds.max / paneHeight) * 100,
        });
  const end = (): void => {
    const done = drag.current;
    drag.current = null;
    setTip(null);
    onPreview(null);
    // 끌지 않은 클릭(더블클릭 포함)은 저장하지 않음: 좁아서 줄여 그린 폭이 저장값을 덮지 않게 (Review Focus 1)
    done && done.px !== done.start && onCommit(done.px, false);
  };
  const defaultPx = right ? OVERLAY_W.default : OVERLAY_H.default * paneHeight;
  return (
    <div
      role="separator"
      aria-label={right ? "대화 폭" : "대화 높이"}
      // 핸들 선의 방향: 오른쪽 붙음은 세로 선
      aria-orientation={right ? "vertical" : "horizontal"}
      aria-valuenow={Math.round(size)}
      aria-valuemin={Math.round(bounds.min)}
      aria-valuemax={Math.round(bounds.max)}
      tabIndex={0}
      data-component="OverlayResizeHandle"
      data-dragging={tip ? "" : undefined}
      onPointerDown={(event) => {
        const primary = event.button === 0;
        primary && event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = primary ? { pos: right ? event.clientX : event.clientY, start: size, px: size } : drag.current;
      }}
      onPointerMove={(event) => {
        const current = drag.current;
        const px =
          current &&
          dragOverlaySize({
            start: current.start,
            delta: (right ? event.clientX : event.clientY) - current.pos,
            dock,
            bounds,
          });
        const edge = event.currentTarget.getBoundingClientRect();
        current && px !== null && (drag.current = { ...current, px });
        px !== null && onPreview(px);
        px !== null &&
          setTip({
            ...splitTipPosition(edge, { x: event.clientX, y: event.clientY }, !right, {
              width: window.innerWidth,
              height: window.innerHeight,
            }),
            text: sizeText(px),
          });
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => onCommit(defaultPx, Math.round(defaultPx) !== Math.round(size))}
      onKeyDown={(event) => {
        const delta = splitterKeyDelta(event.key, event.shiftKey, right ? "horizontal" : "vertical");
        const px = delta === null ? null : dragOverlaySize({ start: size, delta, dock, bounds });
        delta !== null && event.preventDefault();
        // 범위 끝에서 더 누르면 그대로: 줄여 그린 폭이 저장값을 덮지 않게
        px !== null && px !== size && onCommit(px, false);
      }}
      className={cn(
        "group absolute z-10 flex items-center justify-center outline-none",
        right
          ? "inset-y-0 left-0 w-pane-gap -translate-x-1/2 cursor-col-resize"
          : "inset-x-0 top-0 h-pane-gap -translate-y-1/2 cursor-row-resize",
      )}
    >
      <span
        className={cn(
          "rounded-full bg-separator-strong opacity-0 transition-opacity delay-150 group-hover:opacity-100",
          right ? "h-8 w-1" : "h-1 w-8",
          // 포커스·끄는 중은 즉시 accent (hover용 지연을 받지 않음), 끄는 동안 가장자리 전체 길이
          "group-focus-visible:bg-accent group-focus-visible:opacity-100 group-focus-visible:delay-0",
          "group-data-dragging:bg-accent group-data-dragging:opacity-100 group-data-dragging:delay-0",
          right ? "group-data-dragging:h-full" : "group-data-dragging:w-full",
        )}
      />
      {tip &&
        createPortal(
          <div
            data-component="OverlaySizeTip"
            style={{
              ...(tip.left === null ? {} : { left: tip.left }),
              ...(tip.right === null ? {} : { right: tip.right }),
              top: tip.top,
            }}
            className="pointer-events-none fixed z-50 rounded-md px-4 py-2 text-caption whitespace-nowrap text-fg glass-l3-sm"
          >
            <span className="numeric">{tip.text}</span>
          </div>,
          document.body,
        )}
    </div>
  );
};

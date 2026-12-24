import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Separator } from "react-resizable-panels";
import { cn } from "../../lib/cn.mts";
import { splitterKeyDelta } from "./splitter-keys.mts";
import { type CollapseSide, type TipPosition, collapseHintOf, splitTipPosition } from "./split-size.mts";

type SplitterProps = {
  readonly orientation?: "horizontal" | "vertical";
  // 스크린 리더용 이름 (예: "검토 패널 크기")
  readonly label: string;
  // 방향키 조절: 경계 이동량(px, 오른쪽·아래 +). 라이브러리 기본 단계(그룹의 5%) 대신 DS 10.5의 16·64px
  readonly onStep?: (delta: number) => void;
  // 끄는 동안 경계 옆에 보일 양쪽 크기 (목업 02-03 "대화 512px · 검토 620px")
  readonly sizeText?: () => string;
  // 쪽별 접히는 넘침(px, 최소의 절반) — 최소에서 더 끌면 그쪽 패널을 흐려 접힘을 예고 (목업 02-05 ④)
  readonly collapse?: { readonly before?: number; readonly after?: number };
};

type Tip = TipPosition & { readonly text: string };

/**
 * 끄는 동안 크기 툴팁 (목업 02-03): 놓을 때까지 경계 옆에서 양쪽 크기와 더블클릭 복원 안내
 * 최소에 닿으면 "(최소)" — 더 끌어도 멈추는 이유. 더블클릭 기본값 복원은 라이브러리 동작이라 안내가 없으면 찾을 수 없었음
 */
const useDragTip = (sizeText: (() => string) | undefined, vertical: boolean, collapse: SplitterProps["collapse"]) => {
  const [tip, setTip] = useState<Tip | null>(null);
  const [hint, setHint] = useState<CollapseSide | null>(null);
  const [dragging, setDragging] = useState(false);
  const edgeRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    // 경계 옆에 (커서는 경계 방향 위치만) — 최소에 닿아 경계가 멈추면 툴팁도 그 자리에
    const move = (event: PointerEvent): void => {
      const edge = edgeRef.current?.getBoundingClientRect();
      edge &&
        setTip({
          ...splitTipPosition(edge, { x: event.clientX, y: event.clientY }, vertical, {
            width: window.innerWidth,
            height: window.innerHeight,
          }),
          text: sizeText?.() ?? "",
        });
      edge &&
        setHint(collapse ? collapseHintOf(edge, { x: event.clientX, y: event.clientY }, vertical, collapse) : null);
    };
    const end = (): void => {
      setDragging(false);
      setTip(null);
      setHint(null);
    };
    const active = dragging && sizeText !== undefined;
    active && window.addEventListener("pointermove", move);
    active && window.addEventListener("pointerup", end);
    active && window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, [dragging, sizeText, vertical, collapse]);
  // 곧 접힐 패널에 표시 (라이브러리 Panel은 스플리터의 바로 앞·뒤 형제) — 내용 흐림은 CSS
  useEffect(() => {
    const edge = edgeRef.current;
    const panel = hint === "before" ? edge?.previousElementSibling : hint === "after" ? edge?.nextElementSibling : null;
    panel?.setAttribute("data-collapse-hint", "");
    return () => panel?.removeAttribute("data-collapse-hint");
  }, [hint]);
  return { tip, hint, edgeRef, start: () => setDragging(true) };
};

/**
 * 패널 사이 스플리터 (DS 10.5): 6px 간격 전체가 히트 영역, 평소에는 보이지 않음
 * hover 시 가운데 캡슐 핸들, 드래그 중 액센트로 늘어남
 */
export const Splitter: React.FC<SplitterProps> = ({
  orientation = "horizontal",
  label,
  onStep,
  sizeText,
  collapse,
}) => {
  const vertical = orientation === "vertical";
  const { tip, hint, edgeRef, start } = useDragTip(sizeText, vertical, collapse);
  return (
    <Separator
      aria-label={label}
      elementRef={edgeRef}
      onPointerDown={(event) => event.button === 0 && start()}
      // 캡처 단계(루트)에서 가로채 라이브러리의 요소 리스너보다 먼저 처리
      onKeyDownCapture={(event) => {
        const delta = onStep ? splitterKeyDelta(event.key, event.shiftKey, orientation) : null;
        delta !== null && event.preventDefault();
        delta !== null && event.stopPropagation();
        delta !== null && onStep?.(delta);
      }}
      className={cn(
        "group relative flex shrink-0 items-center justify-center outline-none",
        vertical ? "h-pane-gap w-full cursor-row-resize" : "h-full w-pane-gap cursor-col-resize",
      )}
    >
      <span
        className={cn(
          "rounded-full bg-separator-strong opacity-0 transition-opacity delay-150",
          vertical ? "h-1 w-8" : "h-8 w-1",
          // 포커스 표시는 즉시 (hover용 지연을 받지 않음)
          "group-focus-visible:bg-accent group-focus-visible:opacity-100 group-focus-visible:delay-0 group-separator-hover:opacity-100",
          "group-separator-active:bg-accent group-separator-active:opacity-100 group-separator-active:delay-0",
          vertical ? "group-separator-active:w-full" : "group-separator-active:h-full",
        )}
      />
      {tip &&
        tip.text &&
        createPortal(
          <div
            data-component="SplitterSizeTip"
            style={{
              ...(tip.left === null ? {} : { left: tip.left }),
              ...(tip.right === null ? {} : { right: tip.right }),
              top: tip.top,
            }}
            className="pointer-events-none fixed z-50 flex items-center gap-3 rounded-md px-4 py-2 text-caption whitespace-nowrap text-fg glass-l3-sm"
          >
            <span className="numeric">{tip.text}</span>
            {/* 흐림만으로 알리지 않음: 놓지 않고 더 끌면 접힌다는 말을 같은 자리에 */}
            {hint ? (
              <span data-component="SplitterCollapseHint" className="text-fg-secondary">
                더 끌면 접힘
              </span>
            ) : (
              <span className="text-fg-tertiary">더블클릭 = 기본값</span>
            )}
          </div>,
          document.body,
        )}
    </Separator>
  );
};

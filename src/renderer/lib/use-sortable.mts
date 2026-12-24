import { useCallback, useEffect, useRef, useState } from "react";
import { DRAG_THRESHOLD_PX, isNoopSlot, movedTo, slotOf } from "./sortable.mts";

// 포인터로 끌어 놓아 순서 바꾸기 (레일 작업 공간·대화 탭): HTML 끌기 대신 포인터 — 파일 놓기 영역과 섞이지 않고 맨 끝 자리도 고를 수 있음

type Press = {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly active: boolean;
  readonly slot: number | null;
};

export type Sortable = {
  // 끄는 항목 (끌기 전·끝나면 null)
  readonly dragging: string | null;
  // 자리 표시 위치 (0 = 첫 항목 앞, 길이 = 마지막 뒤). 제자리면 null
  readonly slot: number | null;
  readonly bindContainer: (node: HTMLElement | null) => void;
  // 항목에 붙일 핸들러 (항목은 data-sortable-id를 가짐)
  readonly onPointerDown: (event: React.PointerEvent<HTMLElement>) => void;
  readonly onClickCapture: (event: React.MouseEvent<HTMLElement>) => void;
};

/**
 * 끌어 놓아 순서 바꾸기
 * @param ids - 옮길 수 있는 항목 (화면 순서). 여기에 없는 항목은 고정
 * @param axis - 끄는 방향 (레일 세로, 탭 가로)
 * @param onReorder - 놓았을 때 새 순서 (바뀐 경우만)
 */
export const useSortable = (
  ids: readonly string[],
  axis: "x" | "y",
  onReorder: (ids: readonly string[]) => void,
): Sortable => {
  const [press, setPressState] = useState<Press | null>(null);
  // 창 이벤트 처리에서 읽는 지금 값 (상태 갱신 함수 안에서 부수 효과를 내지 않게)
  const pressRef = useRef<Press | null>(null);
  const setPress = useCallback((next: Press | null): void => {
    pressRef.current = next;
    setPressState(next);
  }, []);
  const container = useRef<HTMLElement | null>(null);
  const latest = useRef({ ids, onReorder });
  // 끌기를 놓을 때 이어지는 클릭 하나는 무시 (놓은 자리에서 들어가기·탭 고르기가 되지 않게)
  // 브라우저는 pointerup 바로 뒤 같은 차례에 click을 보내므로 다음 틱에 풂 (그 뒤 클릭은 사용자의 새 동작)
  const swallowClick = useRef(false);
  useEffect(() => {
    latest.current = { ids, onReorder };
  }, [ids, onReorder]);

  // 항목 가운데 좌표 (옮길 수 있는 항목만, 화면 순서)
  const centersOf = useCallback(
    (): readonly number[] =>
      [...(container.current?.querySelectorAll<HTMLElement>("[data-sortable-id]") ?? [])]
        .filter((node) => latest.current.ids.includes(node.dataset["sortableId"] ?? ""))
        .map((node) => node.getBoundingClientRect())
        .map((rect) => (axis === "y" ? rect.top + rect.height / 2 : rect.left + rect.width / 2)),
    [axis],
  );

  const pressing = press !== null;
  useEffect(() => {
    const move = (event: PointerEvent): void => {
      const current = pressRef.current;
      const active =
        current !== null &&
        (current.active || Math.hypot(event.clientX - current.x, event.clientY - current.y) >= DRAG_THRESHOLD_PX);
      current &&
        active &&
        setPress({ ...current, active, slot: slotOf(centersOf(), axis === "y" ? event.clientY : event.clientX) });
    };
    const end = (): void => {
      const current = pressRef.current;
      const next =
        current?.active && current.slot !== null
          ? movedTo(latest.current.ids, current.id, current.slot)
          : latest.current.ids;
      swallowClick.current = current?.active === true;
      swallowClick.current && setTimeout(() => (swallowClick.current = false), 0);
      setPress(null);
      next !== latest.current.ids && latest.current.onReorder(next);
    };
    const cancel = (event: KeyboardEvent): void => {
      event.key === "Escape" && setPress(null);
    };
    pressing && window.addEventListener("pointermove", move);
    pressing && window.addEventListener("pointerup", end);
    pressing && window.addEventListener("pointercancel", end);
    pressing && window.addEventListener("keydown", cancel);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("keydown", cancel);
    };
  }, [pressing, axis, centersOf, setPress]);

  const bindContainer = useCallback((node: HTMLElement | null) => {
    container.current = node;
  }, []);

  const dragging = press?.active ? press.id : null;
  const slot = press?.active && press.slot !== null && !isNoopSlot(ids, press.id, press.slot) ? press.slot : null;

  // 누른 항목은 data-sortable-id로 (핸들러를 항목마다 새로 만들지 않음)
  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLElement>): void => {
      const id = event.currentTarget.dataset["sortableId"] ?? "";
      event.button === 0 &&
        latest.current.ids.includes(id) &&
        setPress({ id, x: event.clientX, y: event.clientY, active: false, slot: null });
    },
    [setPress],
  );
  const onClickCapture = useCallback((event: React.MouseEvent<HTMLElement>): void => {
    swallowClick.current && event.stopPropagation();
    swallowClick.current && event.preventDefault();
    swallowClick.current = false;
  }, []);

  return { dragging, slot, bindContainer, onPointerDown, onClickCapture };
};

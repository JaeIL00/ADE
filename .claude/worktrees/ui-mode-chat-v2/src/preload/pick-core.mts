// 프리뷰 선택 스크립트 본체: 통로 없음 (설계 UI-MODE-PREVIEW 3.4·5.2, UI-MODE-ELECTRON 5.3·E12)
// 웹 preload(preview.mts)와 CDP 주입 스크립트(pick-inject.mts)가 같이 씀. 선택 상태가 아니면 아무것도 막지 않음 (<select> 가로채기만 예외)
import type { PageMessage, Point, Rect } from "#shared/domain/preview.mts";
import { type PickNode, elementsInRect, labelOf, pickedOf, plainRect, stepFrom } from "./pick-dom.mts";

// tsconfig.node.json에는 DOM 타입이 없어 쓰는 멤버만 선언 (index.mts와 같은 방식)
type Style = {
  cssText: string;
  display: string;
  left: string;
  top: string;
  width: string;
  height: string;
  borderColor: string;
};
type El = Omit<PickNode, "parentElement" | "children"> & {
  readonly parentElement: El | null;
  readonly children: ArrayLike<El>;
  readonly isConnected: boolean;
  readonly isContentEditable?: boolean;
  readonly style: Style;
  textContent: string | null;
  readonly appendChild: (child: El) => El;
  readonly remove: () => void;
  readonly attachShadow: (init: { readonly mode: "closed" }) => { readonly appendChild: (child: El) => El };
};
type SelectEl = El & {
  readonly disabled: boolean;
  readonly multiple: boolean;
  readonly size: number;
  readonly selectedIndex: number;
  readonly options: ArrayLike<{ readonly label: string; readonly disabled: boolean }>;
  readonly dispatchEvent: (event: unknown) => boolean;
};
type Cancelable = {
  readonly type: string;
  readonly preventDefault: () => void;
  readonly stopImmediatePropagation: () => void;
};
type MouseLike = Cancelable & { readonly button: number; readonly target: El | null };
type PointerLike = MouseLike & { readonly clientX: number; readonly clientY: number };
type KeyLike = Cancelable & { readonly key: string; readonly repeat: boolean; readonly altKey: boolean };
type ListenerOptions = { readonly capture?: boolean; readonly passive?: boolean };
type Listener = readonly [string, (event: never) => void, ListenerOptions?];
declare const window: {
  readonly addEventListener: <E>(type: string, listener: (event: E) => void, options?: ListenerOptions) => void;
  readonly removeEventListener: <E>(type: string, listener: (event: E) => void, options?: ListenerOptions) => void;
};
declare const document: {
  readonly documentElement: El | null;
  readonly body: El | null;
  readonly activeElement: El | null;
  readonly createElement: (tag: string) => El;
};
declare const MutationObserver: new (callback: () => void) => {
  readonly observe: (target: El, options: { readonly childList: true; readonly subtree: true }) => void;
  readonly disconnect: () => void;
};
declare const requestAnimationFrame: (callback: () => void) => number;
declare const HTMLSelectElement: { readonly prototype: object };
declare const Event: new (type: string, init: { readonly bubbles: boolean }) => unknown;

export type PinValue = {
  readonly id?: string;
  readonly rect?: Rect;
  readonly state?: string;
  readonly index?: number;
} | null;

export type PickTransport = {
  readonly send: (message: PageMessage) => void;
  // <select> 목록 가로채기 (E12): CDP 주입 스크립트만 켬
  readonly selectMenu: boolean;
};

export type PickControl = {
  readonly setMode: (on: boolean) => void;
  readonly clear: () => void;
  readonly pin: (pin: PinValue) => void;
  readonly selectValue: (index: number) => void;
  // 리스너·표시를 모두 걷어냄 (CDP 연결이 끝나거나 새 스크립트가 들어올 때)
  readonly stop: () => void;
};

const DRAG_MIN = 4;
const BLUE = "#3b82f6";
const GREEN = "#22c55e";
const LABEL_CSS = `background:${BLUE};color:#fff;font:12px/18px -apple-system,system-ui,sans-serif;padding:0 6px;border-radius:3px;white-space:nowrap`;
const NAV_KEYS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "Escape"];
// PageMessageSchema 제한과 같음: 넘는 목록은 가로채지 않고 진짜 창 목록으로
const MAX_OPTIONS = 500;
const MAX_LABEL = 200;

/**
 * 선택 스크립트 시작 (window에 리스너를 붙임)
 * @param transport - 메시지 보내는 통로와 <select> 가로채기 여부
 * @returns 렌더러·main이 부르는 손잡이
 */
export const startPick = ({ send, selectMenu }: PickTransport): PickControl => {
  // 선택 상태: on은 렌더러·Esc·선택 후 꺼짐, altHeld는 ⌥ 누르는 동안만
  let on = false;
  let altHeld = false;
  let hovered: El | null = null;
  let dragStart: Point | null = null;
  let dragRect: Rect | null = null;
  // 고른 직후 같은 동작의 click이 앱으로 가지 않게
  let swallowClick = false;
  // 고른 대상 추적 (moved·stale)
  let picked: El | null = null;
  let observer: { readonly disconnect: () => void } | null = null;
  let lastRect = "";
  let pending = false;
  // 마지막으로 목록을 연 <select> (selectValue 대상)
  let menuSelect: SelectEl | null = null;
  let overlay: {
    readonly host: El;
    readonly box: El;
    readonly label: El;
    readonly area: El;
    readonly add: (css: string) => El;
  } | null = null;
  // 보낸 대상 핀·칩 힌트: id마다 표시 요소 하나 (턴마다 따로 초록·지움)
  const pins = new Map<string, El>();

  const active = (): boolean => on || altHeld;
  const block = (event: Cancelable): void => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  // 페이지 CSS가 닿지 않는 shadow DOM 안 표시 (클릭은 통과)
  const createOverlay = (): NonNullable<typeof overlay> => {
    const host = document.createElement("div");
    host.style.cssText =
      "all:initial;position:fixed;top:0;left:0;width:0;height:0;pointer-events:none;z-index:2147483647";
    const shadow = host.attachShadow({ mode: "closed" });
    const make = (css: string): El => {
      const el = document.createElement("div");
      el.style.cssText = `position:fixed;display:none;pointer-events:none;box-sizing:border-box;${css}`;
      return shadow.appendChild(el);
    };
    return {
      host,
      box: make(`border:2px solid ${BLUE};background:rgba(59,130,246,0.12);border-radius:2px`),
      label: make(LABEL_CSS),
      area: make(`border:1px dashed ${BLUE};background:rgba(59,130,246,0.08)`),
      add: make,
    };
  };

  // 표시 틀을 만들어 붙임 (문서가 아직 없으면 null)
  const ensureOverlay = (): typeof overlay => {
    overlay = overlay ?? (document.documentElement ? createOverlay() : null);
    overlay && !overlay.host.isConnected && document.documentElement?.appendChild(overlay.host);
    return overlay;
  };

  // 핀 표시 요소: 보낸 대상은 실선(색은 상태), hint는 점선 + 왼쪽 위 번호
  // shortcut: hint 이름표는 늘 대상 위, 화면 맨 위 대상이면 잘림 — 불편하면 render의 label처럼 아래로 뒤집기
  const pinOf = (ui: NonNullable<typeof overlay>, state: string | undefined, index: number | undefined): El => {
    const el = ui.add(
      state === "hint" ? `border:1px dashed ${BLUE};border-radius:2px` : "border:2px solid;border-radius:2px",
    );
    const label = state === "hint" ? el.appendChild(document.createElement("div")) : null;
    label && (label.style.cssText = `position:absolute;left:-1px;top:-20px;${LABEL_CSS}`);
    label && (label.textContent = String(index ?? ""));
    return el;
  };

  const place = (el: El, rect: Rect | null): void => {
    el.style.display = rect ? "block" : "none";
    rect &&
      Object.assign(el.style, {
        left: `${rect.x}px`,
        top: `${rect.y}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
      });
  };

  // hover 외곽선·이름표·드래그 사각형 다시 그리기
  const render = (): void => {
    const show = active();
    const ui = show ? ensureOverlay() : overlay;
    const target = show && !dragRect && hovered?.isConnected ? hovered : null;
    const rect = target ? target.getBoundingClientRect() : null;
    ui && place(ui.box, rect);
    ui && place(ui.area, show ? dragRect : null);
    ui && (ui.label.textContent = target ? labelOf(target) : "");
    ui && (ui.label.style.display = rect ? "block" : "none");
    ui &&
      rect &&
      Object.assign(ui.label.style, {
        left: `${rect.x}px`,
        top: `${rect.y >= 20 ? rect.y - 20 : rect.y + rect.height + 2}px`,
      });
  };

  const unwatch = (): void => {
    observer?.disconnect();
    observer = null;
    picked = null;
  };

  // 고른 대상이 움직이면 moved, 문서에서 빠지면 stale (입력창이 열린 동안만 — 렌더러가 clear로 끝냄)
  const check = (): void => {
    pending = false;
    const el = picked;
    const rect = el?.isConnected ? plainRect(el.getBoundingClientRect()) : null;
    const key = JSON.stringify(rect);
    el && !rect && send({ kind: "stale" });
    el && !rect && unwatch();
    rect && key !== lastRect && send({ kind: "moved", rect });
    lastRect = key;
  };

  // 스크롤·변경이 몰려도 한 프레임에 한 번
  const schedule = (): void => {
    const idle = !pending && picked !== null;
    idle && requestAnimationFrame(check);
    pending ||= idle;
  };

  const watch = (el: El): void => {
    unwatch();
    picked = el;
    lastRect = JSON.stringify(plainRect(el.getBoundingClientRect()));
    const next = new MutationObserver(schedule);
    const root = document.documentElement;
    root && next.observe(root, { childList: true, subtree: true });
    observer = next;
  };

  /**
   * 선택 상태 바꾸기
   * @param next - 새 on·altHeld
   * @param notify - 스스로 바꾼 것만 알림 (렌더러가 보낸 값은 되돌려 보내지 않음)
   */
  const setMode = (next: { readonly on: boolean; readonly alt: boolean }, notify: boolean): void => {
    const before = active();
    on = next.on;
    altHeld = next.alt;
    const now = active();
    // 다시 고르기 시작하면 이전 대상 추적은 끝
    now && !before && unwatch();
    dragStart = now ? dragStart : null;
    dragRect = now ? dragRect : null;
    hovered = now ? hovered : null;
    render();
    notify && now !== before && send({ kind: "mode", on: now });
  };

  // pointer: 마우스로 고름 → 이어지는 click을 삼킴 (키보드 Enter는 click이 안 따라옴)
  const finishPick = (message: PageMessage, pointer: boolean): void => {
    swallowClick = pointer;
    send(message);
    setMode({ on: false, alt: false }, true);
  };

  const pickElement = (el: El, pointer = true): void => {
    finishPick({ kind: "element", element: pickedOf(el) }, pointer);
    watch(el);
  };

  const pickArea = (rect: Rect): void => {
    const body = document.body;
    finishPick({ kind: "area", rect, elements: body ? [...elementsInRect(body, rect)] : [] }, true);
  };

  const rectBetween = (a: Point, b: Point): Rect => ({
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  });

  const pointOf = (event: PointerLike): Point => ({ x: event.clientX, y: event.clientY });

  // 목록을 대신 띄울 <select>: 선택 상태가 아니고, 펼치는 목록(multiple·size 아님)이며, 옵션 수 제한 안
  const menuTarget = (el: El | null): SelectEl | null => {
    const select = selectMenu && !active() && el?.tagName === "SELECT" ? (el as SelectEl) : null;
    return select && !select.disabled && !select.multiple && select.size <= 1 && select.options.length <= MAX_OPTIONS
      ? select
      : null;
  };

  const openMenu = (el: SelectEl): void => {
    menuSelect = el;
    send({
      kind: "select",
      rect: plainRect(el.getBoundingClientRect()),
      options: Array.from(el.options, (option) => ({
        label: option.label.slice(0, MAX_LABEL),
        disabled: option.disabled,
      })),
      selectedIndex: el.selectedIndex,
    });
  };

  // React 제어 컴포넌트도 반응하게 네이티브 setter로 바꾸고 input·change (같은 값이면 네이티브처럼 그대로)
  const selectValue = (index: number): void => {
    const el = menuSelect?.isConnected ? menuSelect : null;
    const option = el?.options[index];
    const changes = el !== null && option !== undefined && !option.disabled && index !== el.selectedIndex;
    const setter = changes
      ? Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "selectedIndex")?.set
      : undefined;
    setter?.call(el, index);
    setter && ["input", "change"].forEach((type) => el?.dispatchEvent(new Event(type, { bubbles: true })));
  };

  const onPointerDown = (event: PointerLike): void => {
    swallowClick = false;
    active() && block(event);
    dragStart = active() && event.button === 0 ? pointOf(event) : null;
  };

  const onPointerMove = (event: PointerLike): void => {
    const start = dragStart;
    const end = pointOf(event);
    const far = start !== null && Math.max(Math.abs(end.x - start.x), Math.abs(end.y - start.y)) >= DRAG_MIN;
    dragRect = start && (dragRect || far) ? rectBetween(start, end) : null;
    hovered = active() ? event.target : hovered;
    active() && render();
  };

  const onPointerUp = (event: PointerLike): void => {
    const start = dragStart;
    const area = dragRect;
    const target = event.target;
    dragStart = null;
    dragRect = null;
    const picking = active() && start !== null;
    active() && block(event);
    picking && area && pickArea(area);
    picking && !area && target && pickElement(target);
  };

  // 선택 중(또는 고른 직후)의 마우스 기본 동작·앱 핸들러 막기, 선택 중이 아닐 땐 <select> 목록만 가로챔
  const onMouse = (event: MouseLike): void => {
    const menu = event.type === "mousedown" && event.button === 0 ? menuTarget(event.target) : null;
    (active() || swallowClick || menu) && block(event);
    swallowClick = event.type === "click" ? false : swallowClick;
    menu && openMenu(menu);
  };

  // U11·U12: 화살표 이동, Enter 선택, Esc 선택 상태 끄기. ⌥은 누르는 동안만 선택 상태 (U13)
  // 입력 중엔 ⌥이 단어 이동 등 편집 키라 선택 상태로 쓰지 않음
  const editing = (): boolean => {
    const el = document.activeElement;
    return !!el && (["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.isContentEditable === true);
  };

  // 포커스된 <select>의 Space·Enter·⌥↓ (네이티브 목록을 여는 키)
  const opensMenu = (event: KeyLike): boolean =>
    event.key === " " || event.key === "Enter" || (event.key === "ArrowDown" && event.altKey);

  const onKeyDown = (event: KeyLike): void => {
    event.key === "Alt" && !event.repeat && !active() && !editing() && setMode({ on, alt: true }, true);
    const handled = active() && NAV_KEYS.includes(event.key);
    handled && block(event);
    const current = hovered?.isConnected ? hovered : null;
    const from = current ?? document.body;
    const step = handled && from && event.key.startsWith("Arrow") ? stepFrom(from, event.key) : null;
    hovered = step ?? hovered;
    step && render();
    handled && event.key === "Enter" && current && pickElement(current, false);
    handled && event.key === "Escape" && setMode({ on: false, alt: false }, true);
    const menu = !handled && opensMenu(event) ? menuTarget(document.activeElement) : null;
    menu && block(event);
    menu && openMenu(menu);
  };

  const onKeyUp = (event: KeyLike): void => {
    event.key === "Alt" && altHeld && setMode({ on, alt: false }, true);
  };

  // 창 밖에서 ⌥을 떼면 keyup이 안 옴
  const onBlur = (): void => {
    altHeld && setMode({ on, alt: false }, true);
  };

  const onScroll = (): void => {
    schedule();
    active() && render();
  };

  const capture = { capture: true } as const;
  const listeners: readonly Listener[] = [
    ["pointerdown", onPointerDown, capture],
    ["pointermove", onPointerMove, capture],
    ["pointerup", onPointerUp, capture],
    ...["mousedown", "mouseup", "click", "dblclick", "auxclick", "contextmenu", "dragstart"].map((type): Listener => [
      type,
      onMouse,
      capture,
    ]),
    ["keydown", onKeyDown, capture],
    ["keyup", onKeyUp, capture],
    ["blur", onBlur],
    ["scroll", onScroll, { capture: true, passive: true }],
    ["resize", onScroll, { passive: true }],
  ];
  listeners.forEach(([type, listener, options]) => window.addEventListener(type, listener, options));

  return {
    setMode: (value) => value !== active() && setMode({ on: value, alt: false }, false),
    clear: unwatch,
    // 보낸 대상 핀 (설계 3.4·V2 C16): id마다 active 파랑 → done 초록 → clear 지움. 새로고침되면 사라져도 됨
    pin: (pin) => {
      const id = pin?.id ?? "pin";
      const state = pin?.state;
      const shown = state === "active" || state === "done" || state === "hint";
      const rect = shown ? (pin?.rect ?? null) : null;
      const ui = rect ? ensureOverlay() : null;
      const el = ui ? (pins.get(id) ?? pinOf(ui, state, pin?.index)) : null;
      el ? pins.set(id, el) : pins.get(id)?.remove();
      !el && pins.delete(id);
      el && place(el, rect);
      el && state !== "hint" && (el.style.borderColor = state === "done" ? GREEN : BLUE);
    },
    selectValue,
    stop: () => {
      listeners.forEach(([type, listener, options]) => window.removeEventListener(type, listener, options));
      setMode({ on: false, alt: false }, false);
      unwatch();
      overlay?.host.remove();
      overlay = null;
      pins.clear();
      menuSelect = null;
    },
  };
};

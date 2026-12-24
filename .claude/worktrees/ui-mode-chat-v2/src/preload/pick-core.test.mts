import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PageMessage, Rect } from "#shared/domain/preview.mts";
import { startPick } from "./pick-core.mts";

// 최소 가짜 DOM: window 리스너 목록, 요소는 쓰는 멤버만
type Listener = (event: unknown) => void;
type FakeEvent = {
  readonly type: string;
  readonly target?: unknown;
  readonly button?: number;
  readonly key?: string;
  readonly altKey?: boolean;
  readonly repeat?: boolean;
  readonly clientX?: number;
  readonly clientY?: number;
};

const RECT: Rect = { x: 10, y: 20, width: 100, height: 30 };

const element = <T extends object>(tagName: string, extra?: T) => {
  const el = {
    tagName,
    classList: [] as string[],
    textContent: "",
    parentElement: null,
    children: [] as unknown[],
    isConnected: true,
    style: {} as Record<string, string>,
    getAttribute: () => null,
    getBoundingClientRect: () => RECT,
    appendChild: (child: unknown) => child,
    remove: () => undefined,
    attachShadow: () => ({ appendChild: (child: unknown) => child }),
  };
  // 지운 요소는 문서 밖 (핀 지우기 확인)
  el.remove = () => void (el.isConnected = false);
  return Object.assign(el, extra ?? {}) as typeof el & T;
};

// 네이티브 selectedIndex setter 자리: 요소 자신의 값(1)은 그대로라 prototype setter를 썼는지 보임
const nativeSets: number[] = [];
const SELECT_PROTO = Object.defineProperty({}, "selectedIndex", {
  set: (value: number) => void nativeSets.push(value),
});

const select = (extra: object = {}) => {
  const events: { type: string; bubbles: boolean }[] = [];
  return element("SELECT", {
    disabled: false,
    multiple: false,
    size: 0,
    selectedIndex: 1,
    options: [
      { label: "하나", disabled: false },
      { label: "둘", disabled: false },
      { label: "셋", disabled: true },
    ],
    events,
    dispatchEvent: (event: Event) => (events.push({ type: event.type, bubbles: event.bubbles }), true),
    ...extra,
  });
};

const setup = (selectMenu: boolean) => {
  const listeners = new Map<string, Listener[]>();
  const body = element("BODY");
  const doc = { documentElement: element("HTML"), body, activeElement: null as unknown, createElement: element };
  vi.stubGlobal("window", {
    addEventListener: (type: string, listener: Listener) =>
      listeners.set(type, [...(listeners.get(type) ?? []), listener]),
    removeEventListener: (type: string, listener: Listener) =>
      listeners.set(
        type,
        (listeners.get(type) ?? []).filter((item) => item !== listener),
      ),
  });
  vi.stubGlobal("document", doc);
  vi.stubGlobal(
    "MutationObserver",
    class {
      observe = () => undefined;
      disconnect = () => undefined;
    },
  );
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.stubGlobal("HTMLSelectElement", { prototype: SELECT_PROTO });
  const sent: PageMessage[] = [];
  const control = startPick({ send: (message) => void sent.push(message), selectMenu });
  // 이벤트를 보내고 막혔는지 돌려줌
  const dispatch = (event: FakeEvent): boolean => {
    const state = { blocked: false };
    const full = {
      clientX: 0,
      clientY: 0,
      button: 0,
      repeat: false,
      altKey: false,
      target: null,
      ...event,
      preventDefault: () => void (state.blocked = true),
      stopImmediatePropagation: () => undefined,
    };
    (listeners.get(event.type) ?? []).forEach((listener) => listener(full));
    return state.blocked;
  };
  return { control, sent, dispatch, doc, body, listeners };
};

describe("pick-core", () => {
  beforeEach(() => void nativeSets.splice(0));
  afterEach(() => vi.unstubAllGlobals());

  it("selectMenu false (웹 preload): <select> mousedown을 막지 않고 아무것도 보내지 않음", () => {
    const { dispatch, sent } = setup(false);
    expect(dispatch({ type: "mousedown", target: select() })).toBe(false);
    expect(sent).toEqual([]);
  });

  it("selectMenu true: <select> 왼쪽 mousedown을 막고 옵션·현재 값·위치를 보냄", () => {
    const { dispatch, sent } = setup(true);
    expect(dispatch({ type: "mousedown", target: select(), button: 2 })).toBe(false);
    expect(dispatch({ type: "mousedown", target: select({ disabled: true }) })).toBe(false);
    expect(dispatch({ type: "mousedown", target: select({ multiple: true }) })).toBe(false);
    expect(sent).toEqual([]);
    expect(dispatch({ type: "mousedown", target: select() })).toBe(true);
    expect(sent).toEqual([
      {
        kind: "select",
        rect: RECT,
        options: [
          { label: "하나", disabled: false },
          { label: "둘", disabled: false },
          { label: "셋", disabled: true },
        ],
        selectedIndex: 1,
      },
    ]);
  });

  it("옵션이 500개를 넘으면 가로채지 않음 (진짜 창 목록)", () => {
    const { dispatch, sent } = setup(true);
    const options = Array.from({ length: 501 }, () => ({ label: "x", disabled: false }));
    expect(dispatch({ type: "mousedown", target: select({ options }) })).toBe(false);
    expect(sent).toEqual([]);
  });

  it("포커스된 <select>의 Space·Enter·⌥↓만 목록을 엶", () => {
    const { dispatch, sent, doc } = setup(true);
    doc.activeElement = select();
    expect(dispatch({ type: "keydown", key: "ArrowDown" })).toBe(false);
    expect(dispatch({ type: "keydown", key: "ArrowDown", altKey: true })).toBe(true);
    expect(dispatch({ type: "keydown", key: " " })).toBe(true);
    expect(sent.map((message) => message.kind)).toEqual(["select", "select"]);
  });

  it("선택 상태에선 <select>도 고를 대상 (목록 열지 않음)", () => {
    const { control, dispatch, sent } = setup(true);
    control.setMode(true);
    const target = select();
    dispatch({ type: "pointerdown", target });
    expect(dispatch({ type: "mousedown", target })).toBe(true);
    dispatch({ type: "pointerup", target });
    expect(sent.map((message) => message.kind)).toEqual(["element", "mode"]);
  });

  it("selectValue: 네이티브 setter로 바꾸고 input·change(bubbles), 비활성·같은 값은 그대로", () => {
    const { control, dispatch } = setup(true);
    const target = select();
    dispatch({ type: "mousedown", target });
    control.selectValue(2);
    control.selectValue(1);
    expect(target.events).toEqual([]);
    control.selectValue(0);
    expect(nativeSets).toEqual([0]);
    expect(target.events).toEqual([
      { type: "input", bubbles: true },
      { type: "change", bubbles: true },
    ]);
  });

  it("⌥ 누르는 동안 선택 상태, 편집 칸에선 무시", () => {
    const { dispatch, sent, doc } = setup(false);
    doc.activeElement = element("INPUT");
    dispatch({ type: "keydown", key: "Alt" });
    expect(sent).toEqual([]);
    doc.activeElement = null;
    dispatch({ type: "keydown", key: "Alt" });
    dispatch({ type: "keyup", key: "Alt" });
    expect(sent).toEqual([
      { kind: "mode", on: true },
      { kind: "mode", on: false },
    ]);
  });

  it("Enter로 고르면 다음 click을 삼키지 않고, 마우스로 고르면 이어지는 click을 삼킴", () => {
    const { control, dispatch, sent, body } = setup(false);
    const button = element("BUTTON", { parentElement: body });
    control.setMode(true);
    dispatch({ type: "pointermove", target: button });
    expect(dispatch({ type: "keydown", key: "Enter" })).toBe(true);
    expect(sent.map((message) => message.kind)).toEqual(["element", "mode"]);
    expect(dispatch({ type: "click", target: button })).toBe(false);
    control.setMode(true);
    dispatch({ type: "pointerdown", target: button });
    dispatch({ type: "pointerup", target: button });
    expect(dispatch({ type: "click", target: button })).toBe(true);
    expect(dispatch({ type: "click", target: button })).toBe(false);
  });

  it("드래그 4px 이상이면 영역, Esc는 선택 상태 끔", () => {
    const { control, dispatch, sent } = setup(false);
    control.setMode(true);
    dispatch({ type: "pointerdown", clientX: 0, clientY: 0 });
    dispatch({ type: "pointermove", clientX: 3, clientY: 3 });
    dispatch({ type: "pointermove", clientX: 40, clientY: 30 });
    dispatch({ type: "pointerup", clientX: 40, clientY: 30 });
    expect(sent[0]).toMatchObject({ kind: "area", rect: { x: 0, y: 0, width: 40, height: 30 } });
    control.setMode(true);
    dispatch({ type: "keydown", key: "Escape" });
    expect(sent.at(-1)).toEqual({ kind: "mode", on: false });
  });

  it("핀은 id마다 따로: done은 그 핀만 초록, clear는 그 핀만 지움", () => {
    const { control, doc } = setup(false);
    const created = vi.spyOn(doc, "createElement");
    const shown = () =>
      created.mock.results
        .map((result) => result.value as ReturnType<typeof element>)
        .filter((el) => el.style.display === "block" && el.isConnected);
    control.pin({ id: "a", rect: RECT, state: "active" });
    control.pin({ id: "b", rect: { ...RECT, y: 80 }, state: "active" });
    expect(shown()).toHaveLength(2);
    control.pin({ id: "a", rect: RECT, state: "done" });
    expect(shown().map((el) => el.style.borderColor)).toEqual(["#22c55e", "#3b82f6"]);
    control.pin({ id: "a", rect: RECT, state: "clear" });
    expect(shown().map((el) => el.style.top)).toEqual(["80px"]);
  });

  it("hint 핀은 점선 + 번호 이름표", () => {
    const { control, doc } = setup(false);
    const created = vi.spyOn(doc, "createElement");
    control.pin({ id: "hint-a", rect: RECT, state: "hint", index: 2 });
    const els = created.mock.results.map((result) => result.value as ReturnType<typeof element>);
    expect(els.some((el) => el.style.cssText?.includes("dashed") && el.style.display === "block")).toBe(true);
    expect(els.some((el) => el.textContent === "2")).toBe(true);
  });

  it("stop: 리스너를 모두 떼어 더는 아무것도 막지 않음", () => {
    const { control, dispatch, listeners } = setup(true);
    control.stop();
    expect([...listeners.values()].flat()).toEqual([]);
    expect(dispatch({ type: "mousedown", target: select() })).toBe(false);
  });
});

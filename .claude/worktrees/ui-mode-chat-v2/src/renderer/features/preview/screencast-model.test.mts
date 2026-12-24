import { describe, expect, it } from "vitest";
import {
  compositionInputOf,
  fitLayout,
  insertedTextOf,
  keyInputOf,
  modifiersOf,
  mouseInputOf,
  reconnectStage,
  selectMenuAnchor,
  sizeLabelOf,
  toPage,
  toPane,
  wheelInputOf,
} from "./screencast-model.mts";

const NO_MODS = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false };

const key = (name: string, code = name, keyCode = 0) => ({
  ...NO_MODS,
  type: "keydown" as "keydown" | "keyup",
  key: name,
  code,
  keyCode,
  isComposing: false,
});

const LAYOUT = fitLayout({ width: 1920, height: 1080 }, { width: 960, height: 800 });

describe("배치·좌표", () => {
  it("축소만, 가운데 (E5)", () =>
    expect(fitLayout({ width: 1920, height: 1080 }, { width: 960, height: 800 })).toEqual({
      scale: 0.5,
      x: 0,
      y: 130,
      width: 960,
      height: 540,
    }));

  it("작은 앱은 확대하지 않음", () =>
    expect(fitLayout({ width: 400, height: 300 }, { width: 960, height: 800 }).scale).toBe(1));

  it("프레임 크기가 바뀌면 좌표도 (Review Focus 4)", () => {
    const before = fitLayout({ width: 1920, height: 1080 }, { width: 960, height: 800 });
    const after = fitLayout({ width: 1280, height: 720 }, { width: 960, height: 800 });
    expect(toPage({ x: 480, y: 400 }, before)).toEqual({ x: 960, y: 540 });
    expect(toPage({ x: 480, y: 400 }, after)).toEqual({ x: 640, y: 360 });
    expect(toPage({ x: 10, y: 10 }, before)).toBeNull();
  });

  it("앱 좌표 → 칸 좌표", () =>
    expect(toPane({ x: 100, y: 200, width: 40, height: 20 }, LAYOUT)).toEqual({
      x: 50,
      y: 230,
      width: 20,
      height: 10,
    }));

  it("크기 표시", () =>
    expect(
      sizeLabelOf(
        { width: 1920, height: 1080 },
        fitLayout({ width: 1920, height: 1080 }, { width: 1190, height: 900 }),
      ),
    ).toBe("1920×1080 · 62%"));
});

describe("<select> 목록 자리 (E12)", () => {
  it("칸 안이면 toPane 그대로", () => {
    const rect = { x: 100, y: 200, width: 200, height: 40 };
    expect(selectMenuAnchor(rect, LAYOUT)).toEqual(toPane(rect, LAYOUT));
  });

  it("오른쪽 아래 끝을 넘는 대상은 칸 안으로 밀림", () =>
    expect(selectMenuAnchor({ x: 1900, y: 1070, width: 100, height: 40 }, LAYOUT)).toEqual({
      x: 910,
      y: 650,
      width: 50,
      height: 20,
    }));

  it("화면보다 큰 대상은 화면 크기로", () =>
    expect(selectMenuAnchor({ x: -100, y: -100, width: 4000, height: 4000 }, LAYOUT)).toEqual({
      x: 0,
      y: 130,
      width: 960,
      height: 540,
    }));
});

describe("마우스·휠", () => {
  const mouse = (type: "mousedown" | "mouseup" | "mousemove", clientX: number, clientY: number, buttons = 0) => ({
    ...NO_MODS,
    type,
    clientX,
    clientY,
    button: 0,
    buttons,
    detail: type === "mousemove" ? 0 : 2,
  });

  it("칸 원점을 빼고 앱 좌표로, 더블클릭 수", () =>
    expect(mouseInputOf(mouse("mousedown", 110, 240, 1), LAYOUT, { x: 10, y: 10 })).toEqual({
      kind: "mouse",
      type: "mousePressed",
      x: 200,
      y: 200,
      button: "left",
      buttons: 1,
      clickCount: 2,
      modifiers: 0,
    }));

  it("여백에서 누름은 버리고, 끌다 놓으면 가장자리로", () => {
    expect(mouseInputOf(mouse("mousedown", 10, 10), LAYOUT, { x: 0, y: 0 })).toBeNull();
    expect(mouseInputOf(mouse("mousemove", 10, 10), LAYOUT, { x: 0, y: 0 })).toBeNull();
    expect(mouseInputOf(mouse("mouseup", 10, 10), LAYOUT, { x: 0, y: 0 })).toMatchObject({
      type: "mouseReleased",
      x: 20,
      y: 0,
    });
    expect(mouseInputOf(mouse("mousemove", 10, 10, 1), LAYOUT, { x: 0, y: 0 })).toMatchObject({
      type: "mouseMoved",
      button: "left",
      clickCount: 0,
    });
  });

  it("휠: 줄 단위는 px로", () =>
    expect(
      wheelInputOf({ ...NO_MODS, clientX: 480, clientY: 400, deltaX: 0, deltaY: 3, deltaMode: 1 }, LAYOUT, {
        x: 0,
        y: 0,
      }),
    ).toEqual({ kind: "wheel", x: 960, y: 540, deltaX: 0, deltaY: 120, modifiers: 0 }));

  it("수식키 비트 (CDP)", () =>
    expect(modifiersOf({ altKey: true, ctrlKey: true, metaKey: true, shiftKey: true })).toBe(15));
});

describe("키 (설계 5.2)", () => {
  it("조합 중 키는 넘기지 않음 (Review Focus 2)", () => {
    expect(keyInputOf({ ...key("Enter"), isComposing: true }, true)).toEqual({ forward: [], keepForAde: false });
    expect(keyInputOf(key("Process", "KeyG", 229), true)).toEqual({ forward: [], keepForAde: false });
  });

  it("ADE 단축키는 ADE에 (⌘⇧I)", () =>
    expect(keyInputOf({ ...key("I", "KeyI"), metaKey: true, shiftKey: true }, true).keepForAde).toBe(true));

  it("⌘C는 copy 명령으로 앱에", () =>
    expect(keyInputOf({ ...key("c", "KeyC"), metaKey: true }, true).forward[0]).toMatchObject({
      kind: "key",
      type: "rawKeyDown",
      commands: ["copy"],
    }));

  it("⇧⌘Z는 redo, mac이 아니면 명령 없이", () => {
    expect(keyInputOf({ ...key("z", "KeyZ"), metaKey: true, shiftKey: true }, true).forward[0]).toMatchObject({
      commands: ["redo"],
    });
    expect(keyInputOf({ ...key("c", "KeyC"), ctrlKey: true }, false).forward[0]).toMatchObject({
      type: "rawKeyDown",
      commands: [],
      modifiers: 2,
    });
  });

  it("글자는 keyDown + text, Enter는 \\r, 방향키는 rawKeyDown, 뗌은 keyUp", () => {
    expect(keyInputOf(key("a", "KeyA", 65), true).forward).toEqual([
      { kind: "key", type: "keyDown", key: "a", code: "KeyA", keyCode: 65, text: "a", modifiers: 0, commands: [] },
    ]);
    expect(keyInputOf(key("Enter", "Enter", 13), true).forward[0]).toMatchObject({ type: "keyDown", text: "\r" });
    expect(keyInputOf(key("ArrowDown", "ArrowDown", 40), true).forward[0]).toMatchObject({
      type: "rawKeyDown",
      text: "",
    });
    expect(keyInputOf({ ...key("a", "KeyA", 65), type: "keyup" }, true).forward[0]).toMatchObject({
      type: "keyUp",
      text: "",
    });
  });
});

describe("IME·재연결", () => {
  it("조합 중은 ime, 끝은 text", () => {
    expect(compositionInputOf("compositionupdate", "하")).toEqual({
      kind: "ime",
      text: "하",
      selectionStart: 1,
      selectionEnd: 1,
    });
    expect(compositionInputOf("compositionend", "한")).toEqual({ kind: "text", text: "한" });
  });

  // 조합 없이 바로 들어온 글자 (글자 보기·받아쓰기·조합 뒤 공백 등)
  it("조합 없이 넣은 글자는 앱으로, 조합 중 글자는 넘기지 않음", () => {
    expect(insertedTextOf({ inputType: "insertText", isComposing: false, data: "한글" })).toEqual({
      kind: "text",
      text: "한글",
    });
    expect(insertedTextOf({ inputType: "insertCompositionText", isComposing: true, data: "하" })).toBeNull();
    expect(insertedTextOf({ inputType: "insertText", isComposing: true, data: "하" })).toBeNull();
    expect(insertedTextOf({ inputType: "deleteContentBackward", isComposing: false, data: null })).toBeNull();
  });

  it("재연결 단계", () => expect([4999, 5000, 30000].map(reconnectStage)).toEqual(["quiet", "restarting", "gone"]));
});

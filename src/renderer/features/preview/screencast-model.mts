// Electron 앱 화면 (설계 UI-MODE-ELECTRON 4.2·5.2): 축소 배치·좌표 변환·마우스/키/IME 변환·재연결 단계 (순수)
import type { CdpInput } from "#shared/domain/cdp-input.mts";
import type { Point, Rect, Size } from "#shared/domain/preview.mts";
import { isGlobalShortcut } from "#shared/shortcuts.mts";

// 칸 안에 앱 화면을 그릴 자리 (칸 좌표) + 축소율
export type ScreencastLayout = {
  readonly scale: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

/**
 * 비율 유지 축소, 확대 안 함, 가운데 (E5)
 * @param frame - 앱 화면 CSS 크기
 * @param pane - 프리뷰 칸 크기
 */
export const fitLayout = (frame: Size, pane: Size): ScreencastLayout => {
  const scale =
    frame.width > 0 && frame.height > 0
      ? Math.max(0, Math.min(1, pane.width / frame.width, pane.height / frame.height))
      : 0;
  const width = frame.width * scale;
  const height = frame.height * scale;
  return { scale, x: (pane.width - width) / 2, y: (pane.height - height) / 2, width, height };
};

const inside = (point: Point, layout: ScreencastLayout): boolean =>
  layout.scale > 0 &&
  point.x >= layout.x &&
  point.y >= layout.y &&
  point.x < layout.x + layout.width &&
  point.y < layout.y + layout.height;

const pageOf = (point: Point, layout: ScreencastLayout): Point => ({
  x: (point.x - layout.x) / layout.scale,
  y: (point.y - layout.y) / layout.scale,
});

// 칸 좌표 → 앱 CSS 좌표 (여백이면 null)
export const toPage = (point: Point, layout: ScreencastLayout): Point | null =>
  inside(point, layout) ? pageOf(point, layout) : null;

// 앱 CSS 사각형 → 칸 좌표
export const toPane = (rect: Rect, layout: ScreencastLayout): Rect => ({
  x: layout.x + rect.x * layout.scale,
  y: layout.y + rect.y * layout.scale,
  width: rect.width * layout.scale,
  height: rect.height * layout.scale,
});

const clampSpan = (start: number, size: number, min: number, span: number): readonly [number, number] => {
  const length = Math.min(size, span);
  return [Math.min(Math.max(start, min), min + span - length), length];
};

// <select> 대체 목록 자리 (E12): toPane, 앱 화면 밖으로 나간 대상은 화면 안으로 밀기
export const selectMenuAnchor = (rect: Rect, layout: ScreencastLayout): Rect => {
  const pane = toPane(rect, layout);
  const [x, width] = clampSpan(pane.x, pane.width, layout.x, layout.width);
  const [y, height] = clampSpan(pane.y, pane.height, layout.y, layout.height);
  return { x, y, width, height };
};

type Modified = {
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
};

// CDP modifiers 비트: Alt 1 · Ctrl 2 · Meta 4 · Shift 8
export const modifiersOf = (e: Modified): number =>
  (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);

type MouseLike = Modified & {
  readonly type: "mousedown" | "mouseup" | "mousemove";
  readonly clientX: number;
  readonly clientY: number;
  readonly button: number;
  readonly buttons: number;
  readonly detail: number;
};

const BUTTONS = ["left", "middle", "right"] as const;
// 누른 채 움직일 때의 버튼 (DOM buttons 비트: 왼 1 · 오른 2 · 가운데 4)
const heldButton = (buttons: number): "none" | "left" | "middle" | "right" =>
  buttons & 1 ? "left" : buttons & 4 ? "middle" : buttons & 2 ? "right" : "none";

const clampToImage = (point: Point, layout: ScreencastLayout): Point => ({
  x: Math.min(Math.max(point.x, layout.x), layout.x + layout.width - 1),
  y: Math.min(Math.max(point.y, layout.y), layout.y + layout.height - 1),
});

/**
 * 마우스 이벤트 → CDP 입력. 여백에서 누름·그냥 움직임은 버리고, 끌기·뗌은 가장자리로 붙임 (버튼이 눌린 채 남지 않게)
 * @param paneOrigin - 칸 왼쪽 위의 client 좌표
 */
export const mouseInputOf = (e: MouseLike, layout: ScreencastLayout, paneOrigin: Point): CdpInput | null => {
  const point = { x: e.clientX - paneOrigin.x, y: e.clientY - paneOrigin.y };
  const dragging = e.type === "mouseup" || (e.type === "mousemove" && e.buttons !== 0);
  const page =
    toPage(point, layout) ?? (dragging && layout.scale > 0 ? pageOf(clampToImage(point, layout), layout) : null);
  const move = e.type === "mousemove";
  return page
    ? {
        kind: "mouse",
        type: move ? "mouseMoved" : e.type === "mousedown" ? "mousePressed" : "mouseReleased",
        x: page.x,
        y: page.y,
        button: move ? heldButton(e.buttons) : (BUTTONS[e.button] ?? "none"),
        buttons: e.buttons & 31,
        clickCount: move ? 0 : Math.min(Math.max(e.detail, 1), 10),
        modifiers: modifiersOf(e),
      }
    : null;
};

type WheelLike = Modified & {
  readonly clientX: number;
  readonly clientY: number;
  readonly deltaX: number;
  readonly deltaY: number;
  readonly deltaMode: number;
};

// 줄 단위 휠(deltaMode 1)을 px로
const LINE_PX = 40;

export const wheelInputOf = (e: WheelLike, layout: ScreencastLayout, paneOrigin: Point): CdpInput | null => {
  const page = toPage({ x: e.clientX - paneOrigin.x, y: e.clientY - paneOrigin.y }, layout);
  const unit = e.deltaMode === 1 ? LINE_PX : 1;
  return page
    ? {
        kind: "wheel",
        x: page.x,
        y: page.y,
        deltaX: e.deltaX * unit,
        deltaY: e.deltaY * unit,
        modifiers: modifiersOf(e),
      }
    : null;
};

type KeyLike = Modified & {
  readonly type: "keydown" | "keyup";
  readonly key: string;
  readonly code: string;
  readonly keyCode: number;
  readonly isComposing: boolean;
};

export type KeyForward = { readonly forward: readonly CdpInput[]; readonly keepForAde: boolean };

// macOS 편집 키 → Chromium 편집 명령 (ADE 편집 메뉴 role과 겹쳐 반드시 앱으로, 설계 5.2)
const MAC_EDIT_COMMANDS: Readonly<Record<string, string>> = {
  KeyA: "selectAll",
  KeyC: "copy",
  KeyV: "paste",
  KeyX: "cut",
  KeyZ: "undo",
  ShiftKeyZ: "redo",
};

const macEditCommand = (e: KeyLike): string | null =>
  e.metaKey && !e.ctrlKey && !e.altKey ? (MAC_EDIT_COMMANDS[`${e.shiftKey ? "Shift" : ""}${e.code}`] ?? null) : null;

// 글자를 넣는 키: 한 글자(⌘·⌃ 없이) 또는 Enter
const textOf = (e: KeyLike): string =>
  e.ctrlKey || e.metaKey ? "" : e.key === "Enter" ? "\r" : [...e.key].length === 1 ? e.key : "";

const NOTHING: KeyForward = { forward: [], keepForAde: false };

/**
 * 키 이벤트 → 앱으로 넘길 CDP 입력 (설계 5.2)
 * 조합 중 → 무시 · 편집 키(mac) → rawKeyDown + commands · ADE 전역 단축키 → ADE가 받음 · 글자 → keyDown · 나머지 → rawKeyDown · 뗌 → keyUp
 * @returns keepForAde면 렌더러가 막지도 넘기지도 않음 (메뉴가 받음)
 */
export const keyInputOf = (e: KeyLike, mac: boolean): KeyForward => {
  const command = mac && e.type === "keydown" ? macEditCommand(e) : null;
  const text = e.type === "keydown" ? textOf(e) : "";
  const base = {
    kind: "key",
    key: e.key.slice(0, 32),
    code: e.code.slice(0, 32),
    keyCode: e.keyCode & 255,
    modifiers: modifiersOf(e),
  } as const;
  return e.isComposing || e.keyCode === 229
    ? NOTHING
    : command
      ? { forward: [{ ...base, type: "rawKeyDown", text: "", commands: [command] }], keepForAde: false }
      : isGlobalShortcut(e, mac)
        ? { forward: [], keepForAde: true }
        : {
            forward: [
              {
                ...base,
                type: e.type === "keyup" ? "keyUp" : text ? "keyDown" : "rawKeyDown",
                text,
                commands: [],
              },
            ],
            keepForAde: false,
          };
};

// 조합 중 글자는 imeSetComposition, 조합이 끝나면 insertText
export const compositionInputOf = (type: "compositionupdate" | "compositionend", data: string): CdpInput => {
  const composing = data.slice(0, 200);
  return type === "compositionupdate"
    ? { kind: "ime", text: composing, selectionStart: composing.length, selectionEnd: composing.length }
    : { kind: "text", text: data.slice(0, 2000) };
};

// 조합 없이 숨은 입력칸에 바로 들어온 글자 (글자 보기·받아쓰기·조합 뒤 공백): keydown이 229라 넘기지 못한 것
export const insertedTextOf = (e: {
  readonly inputType: string;
  readonly isComposing: boolean;
  readonly data: string | null;
}): CdpInput | null =>
  e.inputType === "insertText" && !e.isComposing && e.data ? { kind: "text", text: e.data.slice(0, 2000) } : null;

// 끊긴 뒤 안내 단계 (설계 4.3): 5초까지 조용히, 30초까지 재시작 중, 넘으면 종료
export const reconnectStage = (elapsedMs: number): "quiet" | "restarting" | "gone" =>
  elapsedMs < 5_000 ? "quiet" : elapsedMs < 30_000 ? "restarting" : "gone";

// 머리 크기 표시: `1920×1080 · 62%`
export const sizeLabelOf = (frame: Size, layout: ScreencastLayout): string =>
  `${frame.width}×${frame.height} · ${Math.round(layout.scale * 100)}%`;

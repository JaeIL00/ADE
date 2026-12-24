// CDP 순수 규칙: 대상 목록·디버거 주소 검사·Electron 판별·재연결 대상·캡처 자르기·입력 변환 (설계 UI-MODE-ELECTRON 5.1·5.2·5.4·5.6)
import { z } from "zod";
import type { CdpInput } from "#shared/domain/cdp-input.mts";
import type { Rect, Size } from "#shared/domain/preview.mts";

export type CdpPage = {
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly webSocketDebuggerUrl: string;
};

const PageSchema = z.object({
  type: z.literal("page"),
  id: z.string(),
  title: z.string(),
  url: z.string(),
  webSocketDebuggerUrl: z.string(),
});

const DEBUGGER_HOSTS = ["127.0.0.1", "localhost"];

// /json/list 응답에서 앱 화면(page)만, 모양이 틀린 항목은 버림
export const pagesOf = (list: unknown): readonly CdpPage[] =>
  (Array.isArray(list) ? list : [])
    .map((item) => PageSchema.safeParse(item))
    .flatMap((parsed) => (parsed.success ? [parsed.data] : []))
    .filter((item) => !item.url.startsWith("devtools://"))
    .map(({ id, title, url, webSocketDebuggerUrl }) => ({ id, title, url, webSocketDebuggerUrl }));

// 응답이 다른 곳으로 보내지 못하게: 루프백 ws + 요청한 포트만
export const debuggerUrlAllowed = (wsUrl: string, port: number): boolean => {
  const parsed = URL.canParse(wsUrl) ? new URL(wsUrl) : null;
  return (
    parsed !== null &&
    parsed.protocol === "ws:" &&
    DEBUGGER_HOSTS.includes(parsed.hostname) &&
    Number(parsed.port) === port
  );
};

// 붙는 주소는 목록을 읽은 곳과 같은 127.0.0.1로 (localhost가 다른 주소로 풀리지 않게, 포트·경로는 그대로)
// debuggerUrlAllowed를 통과한 주소에만 씀
export const loopbackDebuggerUrl = (wsUrl: string): string =>
  ((url: URL) => `ws://127.0.0.1:${url.port}${url.pathname}${url.search}`)(new URL(wsUrl));

// /json/version의 Browser에는 Electron 표시가 없어 User-Agent로 판별
export const isElectronVersion = (json: unknown): boolean => {
  const parsed = z.object({ "User-Agent": z.string() }).safeParse(json);
  return parsed.success && parsed.data["User-Agent"].includes("Electron/");
};

const screenKeyOf = (url: string): string | null =>
  URL.canParse(url) ? ((parsed: URL) => parsed.origin + parsed.pathname)(new URL(url)) : null;

// 같은 주소 → 같은 origin + 경로 → 첫 page (해시 라우팅은 경로가 같아 주소 일치를 먼저 봄)
export const reconnectPage = (pages: readonly CdpPage[], lastUrl: string | null): CdpPage | null => {
  const lastKey = lastUrl === null ? null : screenKeyOf(lastUrl);
  return (
    pages.find((candidate) => candidate.url === lastUrl) ??
    pages.find((candidate) => lastKey !== null && screenKeyOf(candidate.url) === lastKey) ??
    pages[0] ??
    null
  );
};

const clamp = (value: number, max: number): number => Math.min(Math.max(value, 0), max);

// 화면 CSS 좌표 사각형 → 전체 캡처 이미지 픽셀 상자 (이미지 밖은 잘라 냄)
export const cropBox = (rect: Rect, image: Size, viewport: Size): Rect => {
  const scale = viewport.width > 0 ? image.width / viewport.width : 1;
  const left = clamp(Math.round(rect.x * scale), image.width);
  const top = clamp(Math.round(rect.y * scale), image.height);
  const right = clamp(Math.round((rect.x + rect.width) * scale), image.width);
  const bottom = clamp(Math.round((rect.y + rect.height) * scale), image.height);
  return { x: left, y: top, width: Math.max(right - left, 0), height: Math.max(bottom - top, 0) };
};

export type CdpCommand = { readonly method: string; readonly params: Record<string, unknown> };

// 검사된 입력 → CDP 명령 (값은 스키마 필드만 옮김)
export const cdpParamsOf = (input: CdpInput): CdpCommand => {
  switch (input.kind) {
    case "mouse":
      return {
        method: "Input.dispatchMouseEvent",
        params: {
          type: input.type,
          x: input.x,
          y: input.y,
          button: input.button,
          buttons: input.buttons,
          clickCount: input.clickCount,
          modifiers: input.modifiers,
        },
      };
    case "wheel":
      return {
        method: "Input.dispatchMouseEvent",
        params: {
          type: "mouseWheel",
          x: input.x,
          y: input.y,
          deltaX: input.deltaX,
          deltaY: input.deltaY,
          modifiers: input.modifiers,
        },
      };
    case "key":
      return {
        method: "Input.dispatchKeyEvent",
        params: {
          type: input.type,
          key: input.key,
          code: input.code,
          windowsVirtualKeyCode: input.keyCode,
          text: input.text,
          modifiers: input.modifiers,
          commands: input.commands,
        },
      };
    case "text":
      return { method: "Input.insertText", params: { text: input.text } };
    case "ime":
      return {
        method: "Input.imeSetComposition",
        params: { text: input.text, selectionStart: input.selectionStart, selectionEnd: input.selectionEnd },
      };
  }
};

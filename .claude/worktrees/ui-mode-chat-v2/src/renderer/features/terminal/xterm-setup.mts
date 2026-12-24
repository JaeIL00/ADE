import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal } from "@xterm/xterm";
import { isGlobalKey } from "../../lib/keys.mts";
import { buildXtermTheme, readTerminalColors } from "../../theme/xterm-theme.mts";
import { createGpuToggle } from "./gpu-toggle.mts";

// 스크롤백 제한 (PRD R6: 메모리)
const SCROLLBACK_LINES = 5000;

export type XtermInstance = {
  readonly terminal: Terminal;
  readonly fit: FitAddon;
  // WebGL 렌더러 켜고 끄기 (보이는 터미널만, 끄면 DOM 렌더러)
  readonly setGpu: (on: boolean) => void;
  readonly dispose: () => void;
};

// WebGL 렌더러를 붙이고 실패하면 기본(DOM) 렌더러 유지 (DS 11.16)
const attachWebgl = (terminal: Terminal, onLost: () => void): WebglAddon | null => {
  // WebGL 컨텍스트를 만들지 못하는 환경(가상 GPU 등)에서는 예외
  try {
    const webgl = new WebglAddon();
    webgl.onContextLoss(onLost);
    terminal.loadAddon(webgl);
    return webgl;
  } catch {
    return null;
  }
};

/**
 * xterm 인스턴스 생성 (토큰 테마, 블록 커서, 동작 줄이기면 깜빡임 끔)
 */
export const createXterm = (container: HTMLElement): XtermInstance => {
  const root = document.documentElement;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const terminal = new Terminal({
    scrollback: SCROLLBACK_LINES,
    cursorStyle: "block",
    // 포커스가 없으면 속 빈 블록 (목업 09-10 — 입력이 여기로 오지 않음을 커서로도)
    cursorInactiveStyle: "outline",
    cursorBlink: !reducedMotion,
    fontFamily: getComputedStyle(root).getPropertyValue("--font-mono").trim() || "monospace",
    fontSize: 13,
    lineHeight: 18 / 13,
    theme: buildXtermTheme(readTerminalColors(root)),
    macOptionIsMeta: true,
  });
  // 앱 전역 키는 셸로 보내지 않고 앱 메뉴로: ⇧⌘⏎(대화 집중)가 Enter로 전달돼 입력 중인 명령이 실행되던 문제
  // Esc는 선택이 있으면 선택만 해제 (떠 있는 "채팅에 첨부"도 함께 사라짐, 목업 09-07) — 셸에는 보내지 않음
  terminal.attachCustomKeyEventHandler((event) => {
    const clears = event.type === "keydown" && event.key === "Escape" && terminal.hasSelection();
    clears && terminal.clearSelection();
    return !isGlobalKey(event) && !clears;
  });
  const fit = new FitAddon();
  terminal.loadAddon(fit);
  terminal.open(container);
  // E2E 빌드는 DOM 렌더러: 캔버스(WebGL)에는 읽을 수 있는 글자가 없어 출력을 검증할 수 없음
  const gpu = createGpuToggle(
    (onLost) => (import.meta.env.MODE === "e2e" ? null : attachWebgl(terminal, onLost)),
    () => console.warn("[terminal] WebGL 컨텍스트를 잃어 DOM 렌더러로 그림 (다시 보이면 다시 붙임)"),
  );
  return {
    terminal,
    fit,
    setGpu: gpu.set,
    dispose: () => {
      gpu.dispose();
      terminal.dispose();
    },
  };
};

// 외관이 바뀌면 테마 다시 적용
export const refreshXtermTheme = (terminal: Terminal): void => {
  terminal.options.theme = buildXtermTheme(readTerminalColors(document.documentElement));
};

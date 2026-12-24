// 터미널 테마 (DS 11.16): 토큰에서 생성, 커서는 액센트
export type TerminalColors = {
  readonly background: string;
  readonly foreground: string;
  readonly accent: string;
  readonly selection: string;
  // 포커스가 없을 때 선택 (목업 09-10: 같은 규칙 — 포커스 --accent-subtle / 비포커스 --bg-selected-inactive)
  readonly selectionInactive: string;
  readonly muted: string;
  readonly red: string;
  readonly green: string;
  readonly yellow: string;
  readonly blue: string;
  readonly magenta: string;
  readonly cyan: string;
  // 오버레이 스크롤바 막대 (UX 6)
  readonly scrollThumb: string;
  readonly scrollThumbHover: string;
};

// xterm ITheme의 쓰는 부분
export type XtermTheme = Readonly<Record<string, string>>;

/**
 * 토큰 색 → xterm 테마 (ANSI 16색: 토큰에 없는 검정·흰색·밝은 색은 전경·흐린 글자에서 파생)
 */
export const buildXtermTheme = (colors: TerminalColors): XtermTheme => ({
  background: colors.background,
  foreground: colors.foreground,
  cursor: colors.accent,
  cursorAccent: colors.background,
  selectionBackground: colors.selection,
  selectionInactiveBackground: colors.selectionInactive,
  black: colors.foreground,
  red: colors.red,
  green: colors.green,
  yellow: colors.yellow,
  blue: colors.blue,
  magenta: colors.magenta,
  cyan: colors.cyan,
  white: colors.muted,
  brightBlack: colors.muted,
  brightRed: colors.red,
  brightGreen: colors.green,
  brightYellow: colors.yellow,
  brightBlue: colors.blue,
  brightMagenta: colors.magenta,
  brightCyan: colors.cyan,
  brightWhite: colors.foreground,
  scrollbarSliderBackground: colors.scrollThumb,
  scrollbarSliderHoverBackground: colors.scrollThumbHover,
  scrollbarSliderActiveBackground: colors.scrollThumbHover,
});

// 현재 문서의 토큰 값
export const readTerminalColors = (root: HTMLElement): TerminalColors => {
  const style = getComputedStyle(root);
  const value = (name: string): string => style.getPropertyValue(name).trim();
  return {
    background: value("--bg-surface"),
    foreground: value("--syn-plain"),
    accent: value("--accent"),
    selection: value("--accent-subtle"),
    selectionInactive: value("--bg-selected-inactive"),
    muted: value("--syn-comment"),
    red: value("--ansi-red"),
    green: value("--ansi-green"),
    yellow: value("--ansi-yellow"),
    blue: value("--ansi-blue"),
    magenta: value("--ansi-magenta"),
    scrollThumb: value("--scroll-thumb"),
    scrollThumbHover: value("--scroll-thumb-hover"),
    cyan: value("--ansi-cyan"),
  };
};

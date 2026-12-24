import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- 테스트는 Node에서 실행되고 앱에 포함되지 않음 (CSS 원문을 읽는 용도, ?raw는 빈 문자열)
import { readFileSync } from "node:fs";
import { cn } from "./cn.mts";

// theme.css의 글자 크기 토큰 (--text-caption-2 등, 줄 높이·굵기 보조 값 제외)
const theme = readFileSync(new URL("../styles/theme.css", import.meta.url), "utf8");

const textTokens = (): readonly string[] => [
  ...new Set(
    [...theme.matchAll(/--text-([a-z0-9-]+?):/g)]
      .map((match) => match[1] ?? "")
      .filter((name) => name !== "" && !name.includes("--")),
  ),
];

describe("cn", () => {
  it.each([
    ["글자 크기와 글자 색은 공존", "text-body text-fg", "text-body text-fg"],
    ["타입 스케일끼리는 병합", "text-body text-chat", "text-chat"],
    // 키캡(Kbd)의 크기 — 빠지면 색 클래스로 읽혀 지워지고 키캡이 부모 글자 크기로 커짐
    ["caption-2와 글자 색은 공존", "text-caption-2 text-fg-tertiary", "text-caption-2 text-fg-tertiary"],
    ["트리 글자 크기와 글자 색은 공존", "text-tree text-fg", "text-tree text-fg"],
    ["트리 행 높이 병합", "h-control-sm h-tree-row", "h-tree-row"],
    ["의미 간격과 숫자 간격 병합", "px-inset-panel px-4", "px-4"],
    ["커스텀 반경 병합", "rounded-md rounded-pane", "rounded-pane"],
    ["elevation 그룹 병합", "elevation-sm elevation-md", "elevation-md"],
    ["재질 그룹 병합", "glass-l1 surface-l2", "surface-l2"],
  ])("%s", (_label, input, expected) => {
    expect(cn(input)).toBe(expected);
  });

  // 새 글자 크기 토큰을 theme.css에 더하고 cn 설정에 빠뜨리면 색과 함께 쓸 때 조용히 지워짐
  it("theme.css의 모든 글자 크기 토큰은 글자 색과 공존", () => {
    const tokens = textTokens();
    expect(tokens).toContain("caption-2");
    tokens.forEach((name) => expect(cn(`text-${name} text-fg`)).toBe(`text-${name} text-fg`));
  });

  // 의미 간격 토큰(h-session-row 등)도 cn 설정에 있어야 같은 속성 클래스와 병합됨 (빠지면 둘 다 남아 CSS 순서로 결정)
  it("theme.css의 모든 의미 간격 토큰은 숫자 간격과 병합", () => {
    const names = [...theme.matchAll(/--spacing-([a-z][a-z0-9-]*):/g)].map((match) => match[1] ?? "");
    expect(names).toContain("session-row");
    names.forEach((name) => expect(cn(`h-${name} h-4`)).toBe("h-4"));
  });

  it("배경 그림 유틸리티(bg-checkerboard)는 배경색과 공존", () => {
    expect(cn("bg-checkerboard bg-surface")).toBe("bg-checkerboard bg-surface");
  });

  it("조건부 클래스를 처리한다", () => {
    const hidden = false;
    expect(cn("h-control-md", hidden && "hidden", { "bg-accent": true })).toBe("h-control-md bg-accent");
  });
});

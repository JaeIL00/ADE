import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- 테스트는 Node에서 실행되고 앱에 포함되지 않음 (CSS 원문을 읽는 용도)
import { readFileSync } from "node:fs";

// vitest는 CSS ?raw import를 빈 문자열로 줌 → 파일을 직접 읽음 (theme.test와 같음)
const theme = readFileSync(new URL("./theme.css", import.meta.url), "utf8");
const tokens = readFileSync(new URL("./tokens.css", import.meta.url), "utf8");

// 마크다운 제목 위계 (ND, 목업 05-10): 제목이 본문보다 작아지지 않게 — 예전엔 h3(13px)이 채팅 본문(14px)보다 작았음
const sizeOf = (css: string, token: string): number => Number(new RegExp(`--${token}:\\s*(\\d+)px`).exec(css)?.[1]);
const xwide = /\[data-responsive="xwide"\]\s*\{([^}]*)\}/.exec(tokens)?.[1] ?? "";

describe("마크다운 제목 위계", () => {
  it("문서: h1 > h2 > h3 > 본문 · 채팅: 제목 > 본문", () => {
    const [h1, h2, h3, body] = ["text-title-1", "text-doc-h2", "text-chat-heading", "text-chat"].map((token) =>
      sizeOf(theme, token),
    );
    expect([h1, h2, h3, body].every((size) => Number.isFinite(size))).toBe(true);
    expect(h1).toBeGreaterThan(h2 ?? 0);
    expect(h2).toBeGreaterThan(h3 ?? 0);
    expect(h3).toBeGreaterThan(body ?? 0);
  });

  it("큰 화면에서 본문을 키우면 채팅 제목도 함께 (본문과 같아지지 않게)", () => {
    expect(sizeOf(xwide, "text-chat-heading")).toBeGreaterThan(sizeOf(xwide, "text-chat"));
  });
});

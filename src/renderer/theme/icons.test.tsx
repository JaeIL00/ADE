import { CircleAlertIcon, SparkleIcon, SquarePenIcon } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ICONS, Icon } from "./icons.tsx";

describe("ICONS", () => {
  it("금지 아이콘(square-pen, sparkle, circle-alert)이 사전에 없다 (DS 9.5)", () => {
    const glyphs = new Set<unknown>(Object.values(ICONS));
    expect([SquarePenIcon, SparkleIcon, CircleAlertIcon].filter((glyph) => glyphs.has(glyph))).toEqual([]);
  });

  it("한 아이콘 = 한 개념: 같은 아이콘이 두 개념에 쓰이지 않는다 (DS 9.1 원칙 2)", () => {
    const counts = Object.entries(ICONS).reduce(
      (acc, [concept, glyph]) => acc.set(glyph, [...(acc.get(glyph) ?? []), concept]),
      new Map<unknown, string[]>(),
    );
    // bash 모드(!)와 Bash 도구 카드는 DS 9.4에서 같은 개념(터미널 명령)으로 명시
    const shared = [...counts.values()].filter((concepts) => concepts.length > 1);
    expect(shared).toEqual([]);
  });
});

describe("Icon", () => {
  it("뜻(개념 이름)을 data-icon으로 남긴다 — 화면 감사·테스트가 모양이 아니라 뜻으로 확인", () => {
    expect(renderToStaticMarkup(<Icon concept="blocked" />)).toContain('data-icon="blocked"');
  });

  it("stroke 1.5, aria-hidden, 요청 크기로 그린다 (DS 9.2)", () => {
    const html = renderToStaticMarkup(<Icon concept="git" size={20} />);
    expect(html).toContain('stroke-width="1.5"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('width="20"');
  });
});

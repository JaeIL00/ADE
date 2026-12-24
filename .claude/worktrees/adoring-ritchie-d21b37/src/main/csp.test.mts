import { describe, expect, it } from "vitest";
import { buildCsp } from "./csp.mts";

// 지시어 이름 → 값 맵으로 변환
const parse = (csp: string): Map<string, string> =>
  new Map(
    csp.split("; ").map((directive) => {
      const [name = "", ...values] = directive.split(" ");
      return [name, values.join(" ")];
    }),
  );

describe("buildCsp", () => {
  it("프로덕션은 인라인 스크립트와 외부 연결을 허용하지 않는다", () => {
    const csp = parse(buildCsp({ dev: false }));
    expect(csp.get("script-src")).toBe("'self'");
    expect(csp.get("connect-src")).toBe("'self'");
    expect(csp.get("object-src")).toBe("'none'");
    expect(csp.get("frame-src")).toBe("'none'");
  });

  it("폼 제출로 외부에 데이터를 보낼 수 없다 (form-action은 default-src를 따르지 않음)", () => {
    expect(parse(buildCsp({ dev: false })).get("form-action")).toBe("'none'");
    expect(parse(buildCsp({ dev: true })).get("form-action")).toBe("'none'");
  });

  it("wasm-unsafe-eval을 넣지 않는다 (Shiki JS 엔진, 4.2)", () => {
    expect(buildCsp({ dev: false })).not.toContain("wasm-unsafe-eval");
  });

  it("개발 모드는 HMR 웹소켓과 React Refresh 프리앰블만 추가한다", () => {
    const csp = parse(buildCsp({ dev: true }));
    expect(csp.get("connect-src")).toBe("'self' ws://localhost:*");
    expect(csp.get("script-src")).toBe("'self' 'unsafe-inline'");
  });
});

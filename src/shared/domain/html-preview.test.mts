import { describe, expect, it } from "vitest";
import {
  inlinePathOf,
  isHtmlPath,
  localFileLink,
  localHtmlHref,
  openablePathOf,
  projectPathOf,
} from "./html-preview.mts";

const ROOT = "/Users/me/app";

describe("isHtmlPath", () => {
  it(".html·.htm만 (대소문자 무시, 쿼리·해시 제외)", () => {
    expect(isHtmlPath("out/index.html")).toBe(true);
    expect(isHtmlPath("A.HTM")).toBe(true);
    expect(isHtmlPath("page.html#top")).toBe(true);
    expect(isHtmlPath("index.htmlx")).toBe(false);
    expect(isHtmlPath("readme.md")).toBe(false);
  });
});

describe("localHtmlHref", () => {
  it("상대·절대·file:// HTML 링크는 경로로", () => {
    expect(localHtmlHref("demo.html")).toBe("demo.html");
    expect(localHtmlHref("./out/my%20page.html?x=1")).toBe("./out/my page.html");
    expect(localHtmlHref(`file://${ROOT}/a.html`)).toBe(`${ROOT}/a.html`);
  });

  it("웹 링크·HTML이 아닌 파일은 null", () => {
    expect(localHtmlHref("https://example.com/a.html")).toBeNull();
    expect(localHtmlHref("mailto:a@b.c")).toBeNull();
    expect(localHtmlHref("notes.md")).toBeNull();
  });
});

describe("projectPathOf", () => {
  it("루트 안 절대 경로·상대 경로 → 프로젝트 경로", () => {
    expect(projectPathOf(`${ROOT}/out/index.html`, ROOT)).toBe("out/index.html");
    expect(projectPathOf("./demo.html", ROOT)).toBe("demo.html");
  });

  it("프로젝트 밖·상위 이동·루트 자체는 null", () => {
    expect(projectPathOf("/tmp/report.html", ROOT)).toBeNull();
    expect(projectPathOf("../other/a.html", ROOT)).toBeNull();
    expect(projectPathOf(`${ROOT}-other/a.html`, ROOT)).toBeNull();
    expect(projectPathOf("", ROOT)).toBeNull();
  });
});

describe("openablePathOf", () => {
  it("프로젝트 안은 기준 경로, 밖 절대 경로는 그대로, 상위 이동은 null", () => {
    expect(openablePathOf(`${ROOT}/src/a.ts`, ROOT)).toBe("src/a.ts");
    expect(openablePathOf("/tmp/report.md", ROOT)).toBe("/tmp/report.md");
    expect(openablePathOf("/tmp/../etc/hosts", ROOT)).toBeNull();
    expect(openablePathOf("../other/a.ts", ROOT)).toBeNull();
  });
});

describe("localFileLink", () => {
  it("로컬 파일 링크 → 경로·줄 (#L27, :27, :27:5, file://), 다른 링크·HTML은 null", () => {
    expect(localFileLink("src/a.ts#L27")).toEqual({ path: "src/a.ts", line: 27 });
    expect(localFileLink("src/a.ts:27")).toEqual({ path: "src/a.ts", line: 27 });
    expect(localFileLink("/p/src/a.ts:27:5")).toEqual({ path: "/p/src/a.ts", line: 27 });
    expect(localFileLink("src/a.ts")).toEqual({ path: "src/a.ts", line: null });
    expect(localFileLink("file:///p/src/a.ts#L3")).toEqual({ path: "/p/src/a.ts", line: 3 });
    expect(localFileLink("https://example.com/a.ts")).toBeNull();
    expect(localFileLink("mailto:a@b.c")).toBeNull();
    expect(localFileLink("demo.html")).toBeNull();
  });
});

describe("inlinePathOf", () => {
  it("폴더가 있는 파일 경로만 (이름만·URL·일반 코드는 아님)", () => {
    expect(inlinePathOf("src/a.ts:27")).toEqual({ path: "src/a.ts", line: 27 });
    expect(inlinePathOf("src/components/App.tsx")).toEqual({ path: "src/components/App.tsx", line: null });
    expect(inlinePathOf("./src/a.ts:3:9")).toEqual({ path: "./src/a.ts", line: 3 });
    expect(inlinePathOf("/Users/me/p/src/a.ts")).toEqual({ path: "/Users/me/p/src/a.ts", line: null });
    expect(inlinePathOf("App.tsx")).toBeNull();
    expect(inlinePathOf("https://example.com/a.js")).toBeNull();
    expect(inlinePathOf("npm run dev")).toBeNull();
    expect(inlinePathOf("a / b")).toBeNull();
    expect(inlinePathOf("useState()")).toBeNull();
  });
});

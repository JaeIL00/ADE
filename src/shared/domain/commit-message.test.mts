import { describe, expect, it } from "vitest";
import {
  buildCommitPrompt,
  charCountText,
  formatCommitMessage,
  isSummarized,
  parseCommitOutput,
  truncateDiff,
} from "./commit-message.mts";

const fileDiff = (name: string, lines: number): string =>
  [
    `diff --git a/${name} b/${name}`,
    `--- a/${name}`,
    `+++ b/${name}`,
    ...Array.from({ length: lines }, (_, i) => `+line ${i}`),
  ].join("\n");

describe("truncateDiff", () => {
  it("한도 이하면 그대로 (경계 포함)", () => {
    const diff = fileDiff("a.ts", 10);
    expect(truncateDiff(diff, "stat", diff.length)).toBe(diff);
  });

  it("한도를 넘으면 --stat + 파일마다 앞부분, 생략 줄 수 표시, 결과는 한도 근처", () => {
    const diff = [fileDiff("a.ts", 3000), fileDiff("b.ts", 3000)].join("\n");
    const out = truncateDiff(diff, " a.ts | 3000 +\n b.ts | 3000 +", 5000);
    expect(out.startsWith("변경 통계")).toBe(true);
    expect(out).toContain("diff --git a/a.ts b/a.ts");
    expect(out).toContain("diff --git a/b.ts b/b.ts");
    expect(out).toMatch(/… \(\d+줄 생략\)/);
    expect(out.length).toBeLessThan(5000 + 200);
  });
});

describe("buildCommitPrompt·parseCommitOutput", () => {
  it("규칙·최근 커밋·diff를 담음", () => {
    const prompt = buildCommitPrompt({ diff: "DIFF", recent: ["[feat] a", "[fix] b"], rules: "[타입] 한국어 제목" });
    expect(prompt).toContain('"[타입] 한국어 제목"');
    expect(prompt).toContain("- [fix] b");
    expect(prompt.endsWith("diff:\nDIFF")).toBe(true);
  });

  it("제목은 첫 줄만, 형식이 틀리면 null", () => {
    expect(parseCommitOutput({ title: " [feat] 로그인\n추가 ", body: " 본문 " })).toEqual({
      title: "[feat] 로그인",
      body: "본문",
    });
    expect(parseCommitOutput({ body: "x" })).toBeNull();
    expect(parseCommitOutput("text")).toBeNull();
    expect(formatCommitMessage({ title: "t", body: "" })).toBe("t");
    expect(formatCommitMessage({ title: "t", body: "b" })).toBe("t\n\nb");
  });
});

describe("큰 diff 안내 (목업 08-17)", () => {
  it("만 단위 소수 한 자리, 그 아래는 쉼표", () => {
    expect(charCountText(52_340)).toBe("5.2만 자");
    expect(charCountText(120_000)).toBe("12만 자");
    expect(charCountText(9_876)).toBe("9,876자");
  });

  it("한도를 넘으면 축약", () => {
    expect(isSummarized(50_001)).toBe(true);
    expect(isSummarized(50_000)).toBe(false);
  });
});

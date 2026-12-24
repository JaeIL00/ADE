import { describe, expect, it } from "vitest";
import { parseBlame, parseLog, parseNumstat } from "./parsers.mts";

describe("parseNumstat (-z)", () => {
  it("추가·삭제 수, 바이너리, rename(이전 경로)", () => {
    const out = "3\t1\tsrc/a.ts\0-\t-\tlogo.png\0" + "2\t0\t\0old name.ts\0new name.ts\0";
    expect(parseNumstat(out)).toEqual([
      { path: "src/a.ts", added: 3, deleted: 1, binary: false },
      { path: "logo.png", added: 0, deleted: 0, binary: true },
      { path: "new name.ts", origPath: "old name.ts", added: 2, deleted: 0, binary: false },
    ]);
  });

  it("빈 출력은 빈 목록", () => {
    expect(parseNumstat("")).toEqual([]);
  });
});

describe("parseLog", () => {
  it("구분자로 나눈 커밋 목록", () => {
    const out =
      "aaaa\u001fa1\u001f[feat] 로그인\u001fJay\u001f1790000000\u001e\nbbbb\u001fb2\u001ffix: x\u001fJay\u001f1790000100\u001e\n";
    expect(parseLog(out)).toEqual([
      { hash: "aaaa", shortHash: "a1", subject: "[feat] 로그인", author: "Jay", time: 1790000000000 },
      { hash: "bbbb", shortHash: "b2", subject: "fix: x", author: "Jay", time: 1790000100000 },
    ]);
  });
});

describe("parseBlame (--porcelain)", () => {
  const A = "a".repeat(40);
  const B = "b".repeat(40);
  const ZERO = "0".repeat(40);
  const meta = (author: string): string =>
    `author ${author}\nauthor-mail <a@a>\nauthor-time 1790000000\nauthor-tz +0900\nsummary s\nfilename a.ts\n`;

  it("줄 순서대로 작성자, 같은 커밋이 반복되면 처음 나온 이름을 재사용, 커밋 전 줄은 null", () => {
    const out =
      `${A} 1 1 1\n${meta("신재일")}\tconst a = 1;\n` +
      `${B} 2 2 1\n${meta("Jay Kim")}\tauthor 가짜\n` +
      `${A} 3 3 1\n\t${B} 9 9 1\n` +
      `${ZERO} 4 4 1\n${meta("Not Committed Yet")}\tnew\n`;
    expect(parseBlame(out)).toEqual(["신재일", "Jay Kim", "신재일", null]);
  });

  it("빈 출력은 빈 목록", () => {
    expect(parseBlame("")).toEqual([]);
  });
});

describe("parseNumstat 큰 출력", () => {
  it("파일 5만 개와 rename을 빠르게", () => {
    const count = 50_000;
    const fields = Array.from({ length: count }, (_, index) => `1\t2\tsrc/file${index}.ts`);
    const stdout = ["3\t4\t", "old.ts", "new.ts", ...fields, ""].join("\0");
    const started = performance.now();
    const entries = parseNumstat(stdout);
    expect(performance.now() - started).toBeLessThan(500);
    expect(entries).toHaveLength(count + 1);
    expect(entries[0]).toEqual({ path: "new.ts", origPath: "old.ts", added: 3, deleted: 4, binary: false });
    expect(entries.at(-1)).toEqual({ path: `src/file${count - 1}.ts`, added: 1, deleted: 2, binary: false });
  });
});

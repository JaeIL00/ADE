import { describe, expect, it } from "vitest";
import {
  EXPLAIN_FILE_LIMIT,
  EXPLAIN_REQUEST_TITLE,
  buildExplainRequest,
  isExplainRequest,
} from "./skill-retention.mts";

describe("buildExplainRequest", () => {
  it("첫 줄은 고정 제목, 파일 통계와 다섯 항목", () => {
    const text = buildExplainRequest([
      { path: "src/a.mts", added: 12, deleted: 3 },
      { path: "src/b.tsx", added: null, deleted: null },
    ]);
    const lines = text.split("\n");
    expect(lines[0]).toBe(EXPLAIN_REQUEST_TITLE);
    expect(lines).toContain("- src/a.mts (+12 −3)");
    expect(lines).toContain("- src/b.tsx");
    expect(lines.filter((line) => /^[1-5]\. /.test(line))).toHaveLength(5);
    expect(text).toContain("파일을 고치지 말고 읽기만");
  });

  it("상한을 넘는 파일은 '외 N개'로", () => {
    const files = Array.from({ length: EXPLAIN_FILE_LIMIT + 3 }, (_, index) => ({
      path: `f${index}.mts`,
      added: 1,
      deleted: 0,
    }));
    const text = buildExplainRequest(files);
    expect(text).toContain("- 외 3개");
    expect(text).not.toContain(`f${EXPLAIN_FILE_LIMIT}.mts`);
  });
});

describe("isExplainRequest", () => {
  it("앞 공백을 무시하고 첫 줄 제목으로 판정", () => {
    expect(isExplainRequest(`  ${EXPLAIN_REQUEST_TITLE}\n…`)).toBe(true);
    expect(isExplainRequest("변경 설명해줘")).toBe(false);
  });
});

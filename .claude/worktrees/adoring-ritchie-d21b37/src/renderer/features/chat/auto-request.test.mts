import { describe, expect, it } from "vitest";
import type { PrRequestSummary } from "#shared/domain/pr-request.mts";
import { prRequestFields, prRequestSource } from "./auto-request.mts";

const summary: PrRequestSummary = {
  mode: { kind: "create" },
  title: "GitHub PR을 만들어 주세요.",
  hostName: "GitHub",
  repo: "github.com/jay/my-app",
  base: "main",
  head: "feat/login-form",
  draft: false,
  assignMe: true,
  template: ".github/PULL_REQUEST_TEMPLATE.md",
  commits: ["a1b2c3d", "9d41a0f", "3b7e2c1"],
  files: 3,
  lines: { added: 42, deleted: 8 },
  rules: true,
};

describe("prRequestFields", () => {
  it("목업 16-04 순서의 7줄", () => {
    expect(prRequestFields(summary).map((field) => `${field.label}: ${field.value}`)).toEqual([
      "호스트: GitHub · github.com/jay/my-app",
      "head → base: feat/login-form → main",
      "옵션: 초안 아님 · 담당자 @me",
      "템플릿: .github/PULL_REQUEST_TEMPLATE.md",
      "커밋: 3개 · a1b2c3d 9d41a0f 3b7e2c1",
      "변경: 파일 3개 +42 −8",
      "규칙: CLAUDE.md PR 규칙 포함",
    ]);
  });

  it("커밋이 많으면 3개 뒤 말줄임, 없거나 모르는 값은 그렇게", () => {
    const fields = prRequestFields({
      ...summary,
      draft: true,
      assignMe: false,
      template: null,
      commits: ["a", "b", "c", "d"],
      files: 40,
      lines: null,
      rules: false,
    });
    expect(fields.map((field) => field.value)).toEqual([
      "GitHub · github.com/jay/my-app",
      "feat/login-form → main",
      "초안 · 담당자 지정 안 함",
      "없음 · 기본 양식",
      "4개 · a b c …",
      "파일 40개",
      "없음",
    ]);
  });
});

describe("prRequestSource", () => {
  it("만들기·수정", () => {
    expect(prRequestSource(summary)).toBe("Git 패널 · PR 만들기");
    expect(prRequestSource({ ...summary, mode: { kind: "edit", number: 7 } })).toBe("Git 패널 · PR #7 수정");
  });
});

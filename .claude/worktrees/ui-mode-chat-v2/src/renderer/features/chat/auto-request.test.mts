import { describe, expect, it } from "vitest";
import type { PrRequestSummary } from "#shared/domain/pr-request.mts";
import { PLAN_ATTACH_TITLE, checkFixRequestOf } from "#shared/domain/plan.mts";
import {
  SOURCE_LINK_TITLE,
  UI_REQUEST_TITLE_ELEMENT,
  buildSourceLinkRequest,
  type UiTarget,
  buildUiRequest,
} from "#shared/domain/ui-request.mts";
import { autoRequestOf, planBriefView, prRequestFields, prRequestSource } from "./auto-request.mts";

// LoginForm 버튼 하나 (UI 선택 요청 대상)
const LOGIN_BUTTON: UiTarget = {
  url: "http://localhost:5173/login",
  viewport: { width: 1280, height: 800 },
  pick: {
    kind: "element",
    element: {
      tag: "button",
      classes: [],
      text: "",
      path: "main > button",
      source: "src/components/LoginForm.tsx:42:7",
      rect: { x: 0, y: 0, width: 1, height: 1 },
    },
  },
  note: "",
  screenshot: true,
};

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

describe("autoRequestOf", () => {
  it("단계에 붙인 맥락은 출처와 맥락 줄로 요약", () => {
    const view = autoRequestOf(`${PLAN_ATTACH_TITLE}\n\n목표: 검사 성능 로깅`);
    expect(view?.source).toBe("작업 계획 · 단계에 붙임");
    expect(view?.title).toBe(PLAN_ATTACH_TITLE);
    expect(view?.fields).toEqual([{ label: "목표", value: "검사 성능 로깅" }]);
  });

  it("검사 실패 고치기 요청은 명령·종료 코드만 맥락 줄 (출력 끝부분은 원문에)", () => {
    const text = checkFixRequestOf({
      command: "npm run lint",
      passed: false,
      exitCode: 1,
      tail: "error: x\n```",
      ms: 1,
    });
    const view = autoRequestOf(text);
    expect(view?.source).toBe("작업 계획 · 검사 실패 고치기");
    expect(view?.fields).toEqual([
      { label: "명령", value: "npm run lint" },
      { label: "종료 코드", value: "1" },
    ]);
    // 출력 안의 ```보다 긴 울타리
    expect(text).toContain("````\nerror: x\n```\n````");
  });

  it("UI 선택 요청은 출처 칩과 요청·화면·소스", () => {
    const text = buildUiRequest({ prompt: "더 크게, 주황색으로", targets: [LOGIN_BUTTON] });
    const view = autoRequestOf(text);
    expect(view?.source).toBe("UI 선택 · LoginForm.tsx:42");
    expect(view?.title).toBe(UI_REQUEST_TITLE_ELEMENT);
    expect(view?.fields.map((field) => field.label)).toEqual(["요청", "화면", "소스"]);
  });

  it("여러 대상 요청은 요청·화면(다른 경로 수)·대상(종류별 수)", () => {
    const signup = { ...LOGIN_BUTTON, url: "http://localhost:5173/signup" };
    const area: UiTarget = {
      ...signup,
      pick: { kind: "area", rect: { x: 0, y: 0, width: 320, height: 160 }, elements: [] },
    };
    const view = autoRequestOf(buildUiRequest({ prompt: "높이 맞춤", targets: [LOGIN_BUTTON, signup, area] }));
    expect(view?.source).toBe("UI 선택 3개 · LoginForm.tsx:42 외 2");
    expect(view?.fields).toEqual([
      { label: "요청", value: "높이 맞춤" },
      { label: "화면", value: "/login 외 1곳" },
      { label: "대상", value: "3개 · 요소 2 · 영역 1" },
    ]);
  });

  it("소스 위치 연결 요청은 ADE 요청으로", () => {
    const view = autoRequestOf(buildSourceLinkRequest());
    expect(view?.source).toBe("소스 위치 연결 · ADE 요청");
    expect(view?.title).toBe(SOURCE_LINK_TITLE);
  });

  it("사람이 쓴 글은 null", () => {
    expect(autoRequestOf("완료 기준을 승인했습니다.")).toBeNull();
    expect(autoRequestOf("작업 틀이 정한 완료 기준입니다. 승인할까요?")).toBeNull();
  });
});

describe("planBriefView", () => {
  it("첫 줄은 제목, 이름: 값 줄만 맥락 줄 (규칙 문장은 원문에만)", () => {
    const view = planBriefView(
      [
        "이 대화는 ADE 작업 계획의 한 단계입니다.",
        "목표: 검사 성능 로깅",
        "확정 사항: 형식=JSON 한 줄 · 커밋 금지",
        "이 대화의 범위는 3단계입니다. 다른 단계 일은 하지 말고 필요하면 말해 주세요.",
        '이 단계가 끝났다고 보면 답 끝에 ```ade-step 코드 블록으로 {"done":true,"summary":"한 줄"}을 쓰세요.',
      ].join("\n"),
    );
    expect(view.source).toBe("작업 계획 · ADE가 넘긴 맥락");
    expect(view.title).toBe("이 대화는 ADE 작업 계획의 한 단계입니다.");
    expect(view.fields.map((f) => f.label)).toEqual(["목표", "확정 사항"]);
  });
});

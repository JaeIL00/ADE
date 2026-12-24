import { type PrRequestSummary, parsePrRequest } from "#shared/domain/pr-request.mts";
import { CHECK_FIX_TITLE, PLAN_ATTACH_TITLE } from "#shared/domain/plan.mts";
import {
  SOURCE_LINK_TITLE,
  type UiRequestSummary,
  parseUiRequest,
  pathOf,
  uiRequestSource,
} from "#shared/domain/ui-request.mts";

// 요약 한 줄: 이름 · 값 (code = 브랜치·해시·경로처럼 고정폭으로 읽는 값)
export type RequestField = { readonly label: string; readonly value: string; readonly code?: boolean };

// 보여 줄 커밋 해시 수 (넘으면 "…")
const SHOWN_COMMITS = 3;

// 어디서 무엇을 요청했는지 (목업 16-04 출처 "Git 패널 · PR 만들기")
export const prRequestSource = (summary: PrRequestSummary): string =>
  `Git 패널 · ${summary.mode.kind === "edit" ? `PR #${summary.mode.number} 수정` : "PR 만들기"}`;

/**
 * PR 요청 요약 줄 (목업 16-04, 순서 고정): 호스트 · head → base · 옵션 · 템플릿 · 커밋 · 변경 · 규칙
 * @returns 7줄 — 전체 글은 "요청 원문 보기"에
 */
export const prRequestFields = (summary: PrRequestSummary): readonly RequestField[] => {
  const commits = summary.commits.slice(0, SHOWN_COMMITS).join(" ");
  const more = summary.commits.length > SHOWN_COMMITS ? " …" : "";
  return [
    { label: "호스트", value: `${summary.hostName} · ${summary.repo}` },
    { label: "head → base", value: `${summary.head} → ${summary.base}`, code: true },
    {
      label: "옵션",
      value: `${summary.draft ? "초안" : "초안 아님"} · ${summary.assignMe ? "담당자 @me" : "담당자 지정 안 함"}`,
    },
    summary.template
      ? { label: "템플릿", value: summary.template, code: true }
      : { label: "템플릿", value: "없음 · 기본 양식" },
    summary.commits.length > 0
      ? { label: "커밋", value: `${summary.commits.length}개 · ${commits}${more}` }
      : { label: "커밋", value: "없음" },
    {
      label: "변경",
      value:
        summary.files === 0
          ? "없음"
          : `파일 ${summary.files}개${summary.lines ? ` +${summary.lines.added} −${summary.lines.deleted}` : ""}`,
    },
    { label: "규칙", value: summary.rules ? "CLAUDE.md PR 규칙 포함" : "없음" },
  ];
};

// 앱이 대신 쓴 요청의 화면 요약 (말풍선 대신 AutoRequestBlock)
export type AutoRequestView = {
  readonly source: string;
  readonly title: string;
  readonly fields: readonly RequestField[];
};

// 맥락 줄: "목표: …" (이름이 짧은 줄만, 규칙 문장은 원문에)
const FIELD_LINE = /^([^:]{1,12}): (.+)$/;

const fieldsOf = (lines: readonly string[]): readonly RequestField[] =>
  lines.flatMap((line) => {
    const match = FIELD_LINE.exec(line);
    return match?.[1] && match[2] ? [{ label: match[1], value: match[2] }] : [];
  });

/**
 * ADE가 시스템 프롬프트로 넘긴 작업 맥락 요약 (목업 24-08)
 * @param brief - briefOf 문구
 */
export const planBriefView = (brief: string): AutoRequestView => {
  const [title = "", ...rest] = brief.split("\n");
  return { source: "작업 계획 · ADE가 넘긴 맥락", title, fields: fieldsOf(rest) };
};

// 이미 시작한 채팅을 단계에 붙일 때 보낸 글, 검사 실패 고치기 요청이면 요약 (첫 줄 표식, 아니면 null)
const planRequestOf = (text: string): AutoRequestView | null => {
  const [title = "", ...rest] = text.split("\n");
  // 고치기 요청은 첫 문단만 맥락 줄 (출력 끝부분의 "error: …" 줄을 맥락으로 읽지 않게)
  const head = rest.includes("") ? rest.slice(0, rest.indexOf("")) : rest;
  return title === PLAN_ATTACH_TITLE
    ? { source: "작업 계획 · 단계에 붙임", title, fields: fieldsOf(rest) }
    : title === CHECK_FIX_TITLE
      ? { source: "작업 계획 · 검사 실패 고치기", title, fields: fieldsOf(head) }
      : null;
};

// 여러 대상 요청 필드 (설계 UI-MODE-CHAT-V2 5.4): 화면 "/login 외 1곳", 대상 "3개 · 요소 2 · 영역 1"
const manyTargetFields = (ui: UiRequestSummary): readonly RequestField[] => {
  const paths = new Set(ui.urls.map(pathOf));
  const elements = ui.count - ui.areas;
  return [
    { label: "요청", value: ui.prompt },
    { label: "화면", value: `${pathOf(ui.url)}${paths.size > 1 ? ` 외 ${paths.size - 1}곳` : ""}` },
    {
      label: "대상",
      value: [
        `${ui.count}개`,
        ...(elements ? [`요소 ${elements}`] : []),
        ...(ui.areas ? [`영역 ${ui.areas}`] : []),
      ].join(" · "),
    },
  ];
};

// UI 모드에서 보낸 요청 (설계 UI-MODE-PREVIEW 3.6·5.3)
const uiRequestOf = (text: string): AutoRequestView | null => {
  const ui = parseUiRequest(text);
  return text.split("\n", 1)[0] === SOURCE_LINK_TITLE
    ? { source: "소스 위치 연결 · ADE 요청", title: SOURCE_LINK_TITLE, fields: [] }
    : ui
      ? {
          source: uiRequestSource(ui),
          title: text.split("\n", 1)[0] ?? "",
          fields:
            ui.count > 1
              ? manyTargetFields(ui)
              : [
                  { label: "요청", value: ui.prompt },
                  { label: "화면", value: ui.url, code: true },
                  ...(ui.source ? [{ label: "소스", value: ui.source, code: true }] : []),
                ],
        }
      : null;
};

/**
 * 앱이 대신 쓴 요청이면 요약 (PR 요청 · UI 선택 · 작업 계획 맥락)
 * @returns 사람이 쓴 글이면 null
 */
export const autoRequestOf = (text: string): AutoRequestView | null => {
  const pr = parsePrRequest(text);
  return pr
    ? { source: prRequestSource(pr), title: pr.title, fields: prRequestFields(pr) }
    : (uiRequestOf(text) ?? planRequestOf(text));
};

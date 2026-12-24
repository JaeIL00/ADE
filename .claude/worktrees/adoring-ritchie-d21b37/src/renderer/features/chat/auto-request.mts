import type { PrRequestSummary } from "#shared/domain/pr-request.mts";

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

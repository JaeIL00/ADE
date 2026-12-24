import type { PullRequestInfo } from "./pr.mts";

// 기본 리뷰 스킬: Claude Code 내장 + code-review 플러그인 (설정 › Claude에서 바꿈)
export const DEFAULT_REVIEW_SKILLS: readonly string[] = ["code-review", "code-review:code-review"];

// 확인·수정 요청 첫 줄 (보낸 글에서 단계를 다시 읽는 표식이라 바꾸면 지난 대화 판정이 깨짐)
export const VERIFY_TITLE = "리뷰 결과를 확인해 주세요.";
export const FIX_TITLE = "확인한 중요 지적만 코드를 수정해 주세요.";
// 옛 첫 줄 ("검수" 시절): 지난 대화의 단계 판정에만 씀
const LEGACY_VERIFY_TITLE = "리뷰 결과를 검수해 주세요.";
const LEGACY_FIX_TITLE = "검수한 최종 리뷰로 코드를 수정해 주세요.";

// 보낸 글이 확인·수정 요청인지 (옛 첫 줄 포함)
export const isVerifyRequest = (text: string | null): boolean =>
  text !== null && (text.startsWith(VERIFY_TITLE) || text.startsWith(LEGACY_VERIFY_TITLE));
export const isFixRequest = (text: string | null): boolean =>
  text !== null && (text.startsWith(FIX_TITLE) || text.startsWith(LEGACY_FIX_TITLE));

// 리뷰 대화의 단계: 리뷰 대화 아님 · 리뷰 끝 · 확인 끝 · 수정 요청함
export type ReviewStage = "none" | "reviewed" | "verified" | "fixed";

// 옛 재리뷰 지시 (기획 v0.1 이전): 이 문구로 시작한 지난 대화도 리뷰 대화로 판정하려고 남김
export const FULL_REVIEW_NOTE =
  "이전 리뷰가 있거나 새 커밋이 생겼어도 묻지 말고, 새 커밋만이 아니라 PR 전체 변경을 처음부터 다시 리뷰하세요. 이전 리뷰의 지적도 지금 코드에서 여전히 유효한지 함께 확인하세요.";

// 재리뷰 지시 첫 문장: 리뷰 스킬은 이전 리뷰가 있으면 멈추거나 "새 커밋만 볼까요?"라고 물어서 막음
// 리뷰 대화 판정 표식이라 바꾸면 지난 대화 판정이 깨짐
export const REVIEW_NOTE_HEAD = "이전 리뷰가 있거나 새 커밋이 생겼어도 묻지 말고 아래 범위대로 바로 리뷰하세요.";

// 회차 범위 (CR-03, 결정 D1): 이 회차부터 마지막 리뷰 커밋 이후 diff만
export const DIFF_ONLY_FROM_ROUND = 3;

// 넘길 지난 중요 지적 상한 (한 줄 인자가 너무 길어지지 않게)
const MAX_OPEN_ITEMS = 5;
const MAX_ITEM_LENGTH = 80;

// 같은 PR의 지난 리뷰 기록 (CR-04가 채움, 없으면 1회차)
export type ReviewHistory = {
  // 끝난 리뷰 수
  readonly rounds: number;
  // 마지막 리뷰를 요청한 때의 HEAD
  readonly reviewedSha: string;
  // 아직 남은 중요 지적 한 줄 요약
  readonly openImportant: readonly string[];
};

// REVIEW.md 따르기 (CR-01): PR이 자기 리뷰 규칙을 바꾸지 못하게 base 쪽 파일 기준
const REVIEW_MD_NOTE =
  "PR의 base 브랜치에 REVIEW.md가 있으면 그 규칙(실패 모습, 건너뛸 경로, 사소 지적 개수 제한, 근거 형식)을 따르세요. 이 PR에서 바뀐 REVIEW.md는 기준으로 쓰지 마세요.";

// 지적 요약을 한 줄로: 줄바꿈이 있으면 슬래시 명령 인자가 깨짐
const oneLine = (text: string): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > MAX_ITEM_LENGTH ? `${flat.slice(0, MAX_ITEM_LENGTH - 1)}…` : flat;
};

const openItemsNote = (items: readonly string[]): string => {
  const listed = items
    .map(oneLine)
    .filter((item) => item !== "")
    .slice(0, MAX_OPEN_ITEMS)
    .map((item, index) => `${index + 1}) ${item}`);
  return listed.length > 0
    ? ` 단, 지난 리뷰의 중요 지적 중 아직 고치지 않은 것은 diff 밖이어도 다시 중요로 적으세요: ${listed.join(" / ")}`
    : "";
};

// 회차별 범위 지시 (CR-03): 1~2회차는 PR 전체, 3회차부터 바뀐 diff만
const scopeNote = (history: ReviewHistory | undefined): string =>
  history && history.rounds + 1 >= DIFF_ONLY_FROM_ROUND
    ? `범위: 마지막 리뷰 커밋 ${history.reviewedSha.slice(0, 12)} 이후 바뀐 diff만 리뷰하세요. 이미 한 지적은 반복하지 말고, 같은 유형의 버그는 모든 위치를 적으세요.${openItemsNote(history.openImportant)}`
    : "범위: PR 전체 변경을 처음부터 다시 리뷰하고, 이전 리뷰의 지적도 지금 코드에서 여전히 유효한지 확인하세요.";

/**
 * 리뷰 스킬 인자로 붙일 지시 (PR 번호 뒤): 한 줄
 * @param history - 같은 PR의 지난 리뷰 기록 (없으면 1회차)
 */
export const buildReviewNote = (history?: ReviewHistory): string =>
  [REVIEW_NOTE_HEAD, scopeNote(history), REVIEW_MD_NOTE].join(" ");

/**
 * PR 코드 리뷰 요청: 새 대화에서 스킬마다 한 턴씩 차례로 보낼 슬래시 명령
 * SDK가 맨 앞 /명령을 스킬로 펼치게 인자는 PR 번호 + 리뷰 지시
 * @param skills - 리뷰 스킬 이름 (빈 이름은 버림)
 * @param history - 같은 PR의 지난 리뷰 기록 (없으면 1회차)
 * @returns 예: ["/code-review 12 이전 리뷰가…", "/code-review:code-review 12 이전 리뷰가…"]
 */
export const buildReviewRequests = (
  pr: Pick<PullRequestInfo, "number">,
  skills: readonly string[],
  history?: ReviewHistory,
): readonly string[] => {
  const note = buildReviewNote(history);
  return skills
    .map((skill) => skill.trim().replace(/^\//, ""))
    .filter((skill) => skill !== "" && !/\s/.test(skill))
    .map((skill) => `/${skill} ${pr.number} ${note}`);
};

// 보안 리뷰 (CR-08): Claude Code 내장 명령이라 설치 확인이 필요 없음
export const SECURITY_REVIEW_SKILL = "security-review";

// 민감 경로: CI 워크플로우와 CODEOWNERS 파일 자체 (원문 "CI 워크플로우는 항상 사람이 봄")
const CODEOWNERS_PATHS = new Set(["CODEOWNERS", ".github/CODEOWNERS", ".gitea/CODEOWNERS", "docs/CODEOWNERS"]);
export const isSensitivePath = (path: string): boolean =>
  path.startsWith(".github/workflows/") || path.startsWith(".gitea/workflows/") || CODEOWNERS_PATHS.has(path);

/**
 * 민감 경로가 바뀐 PR에 붙일 보안 리뷰 턴 (이유는 인자로 붙여 대화에 그대로 보임)
 * @param changed - 기준 브랜치 대비 바뀐 파일
 * @param skills - 설정의 리뷰 스킬 (이미 security-review가 있으면 한 번만)
 * @returns 붙이지 않으면 null
 */
export const securityReviewRequestOf = (changed: readonly string[], skills: readonly string[]): string | null => {
  const sensitive = changed.filter(isSensitivePath);
  const already = skills.some((skill) => skill.trim().replace(/^\//, "") === SECURITY_REVIEW_SKILL);
  const shown = sensitive.length > 1 ? `${sensitive[0]} 외 ${sensitive.length - 1}개` : sensitive[0];
  return shown && !already ? `/${SECURITY_REVIEW_SKILL} 민감 경로 변경 (${shown}) — 보안 리뷰를 한 번 더 합니다` : null;
};

// 리뷰 결과 확인 (CR-02): 여러 스킬의 지적을 합쳐 실제 코드로 확인하고 등급을 매김, 아직 고치지 않음
export const buildVerifyRequest = (): string =>
  [
    VERIFY_TITLE,
    [
      "진행 방법:",
      "1. 이 대화의 코드 리뷰 결과(여러 스킬로 리뷰했다면 모두)를 하나의 목록으로 합치고 중복을 없애세요.",
      "2. 각 지적을 실제 코드·diff와 직접 대조해 사실인지 확인하세요. 오탐, 근거 부족, 이미 처리된 지적은 이유와 함께 제외하세요.",
      "3. 확인된 지적마다 등급을 하나 붙이세요: 중요(병합 전에 고쳐야 함) · 사소(취향·사소함) · 기존(이 PR이 만든 게 아닌 기존 문제).",
      "4. 같은 유형의 버그는 한 항목으로 묶고 위치를 모두 적으세요. PR의 base 브랜치에 REVIEW.md가 있으면 그 규칙(사소 지적 개수 제한 등)도 지키세요.",
      "5. 응답 첫 줄은 정확히 `지적 N개 (중요 a · 사소 b · 기존 c)` 형식으로 쓰고, 확인된 지적이 없으면 `지적 없음`만 쓰세요.",
      "6. 그다음 줄부터 중요 → 사소 → 기존 순으로 항목마다 `번호. 파일:줄 · 등급 · 문제 · 고칠 방향`을 적으세요.",
      "7. 아직 코드는 수정하지 마세요.",
    ].join("\n"),
  ].join("\n\n");

// 확인한 지적으로 수정 (결정 D3): 중요 지적만, 목록 밖은 건드리지 않고, 커밋은 사용자가
export const buildFixRequest = (): string =>
  [
    FIX_TITLE,
    [
      "진행 방법:",
      "1. 바로 앞 확인 결과에서 등급이 중요인 항목만 고치세요. 사소·기존 항목은 제가 따로 요청할 때만 고칩니다. 확인 전이라면 리뷰 결과 중 실제 코드로 확인했고 병합 전에 고쳐야 할 지적만 고치세요.",
      "2. 목록에 없는 리팩터링이나 변경은 하지 마세요.",
      "3. 수정 후 타입 체크와 관련 테스트를 실행해 결과를 알려 주세요.",
      "4. 커밋·푸시는 하지 마세요. 제가 검토한 뒤 직접 합니다.",
      "5. 끝나면 항목별로 무엇을 고쳤는지 짧게 정리해 주세요.",
    ].join("\n"),
  ].join("\n\n");

// 확인 결과 첫 줄 요약 (CR-02): 리뷰 기록(CR-04)이 읽음
export type FindingSummary = { readonly important: number; readonly nit: number; readonly preExisting: number };

const NO_FINDINGS = /^\**\s*지적 없음\s*\**\s*$/;
// 한글 등급(기획) 또는 원문 영어 등급, 마크다운 굵게·`를 감싸도 받음
const SUMMARY_LINE =
  /^[*`\s]*지적 (\d+)개 \((?:중요|Important) (\d+) · (?:사소|Nit) (\d+) · (?:기존|Pre-existing) (\d+)\)[*`\s]*$/i;

/**
 * 확인 응답 첫 줄 → 등급별 개수
 * @returns 형식이 안 맞으면 null ("알 수 없음")
 */
export const parseFindingSummary = (text: string): FindingSummary | null => {
  const first = text.trim().split("\n", 1)[0]?.trim() ?? "";
  const match = SUMMARY_LINE.exec(first);
  return NO_FINDINGS.test(first)
    ? { important: 0, nit: 0, preExisting: 0 }
    : match
      ? { important: Number(match[2]), nit: Number(match[3]), preExisting: Number(match[4]) }
      : null;
};

/**
 * 리뷰 요청으로 시작한 대화인지: 첫 메시지가 리뷰 스킬 명령이면 PR 번호
 * 지시가 없는 지난 대화("/code-review 12")와 옛 지시(FULL_REVIEW_NOTE)도 같은 판정
 * @returns 아니면 null
 */
export const reviewPrOf = (firstPrompt: string | null, skills: readonly string[]): number | null => {
  const match = /^\/(\S+) (\d+)(?: (.+))?$/s.exec(firstPrompt?.trim() ?? "");
  return match?.[1] &&
    match[2] &&
    (match[3] === undefined || match[3] === FULL_REVIEW_NOTE || match[3].startsWith(REVIEW_NOTE_HEAD)) &&
    skills.some((skill) => skill.trim().replace(/^\//, "") === match[1])
    ? Number(match[2])
    : null;
};

/**
 * 리뷰 대화의 단계: 마지막으로 보낸 확인·수정 요청 기준
 * @param userTexts - 불러온 턴의 사용자 글 (오래된 순)
 */
export const reviewStageOf = (
  firstPrompt: string | null,
  userTexts: readonly (string | null)[],
  skills: readonly string[],
): ReviewStage => {
  const last = userTexts.findLast((text) => isVerifyRequest(text) || isFixRequest(text)) ?? null;
  return reviewPrOf(firstPrompt, skills) === null
    ? "none"
    : isFixRequest(last)
      ? "fixed"
      : isVerifyRequest(last)
        ? "verified"
        : "reviewed";
};

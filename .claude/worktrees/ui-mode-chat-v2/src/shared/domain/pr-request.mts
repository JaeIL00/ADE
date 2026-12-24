import type { PlanPrContext } from "./plan.mts";
import type { GitHost } from "./pr.mts";

// PR 작업에 쓸 도구 (PR-03): GitHub는 gh, Gitea는 tea 또는 Gitea MCP
export type PrTool = "gh" | "tea" | "giteaMcp";

export type PrRequestContext = {
  readonly host: GitHost;
  readonly tool: PrTool;
  readonly mode: { readonly kind: "create" } | { readonly kind: "edit"; readonly number: number; readonly url: string };
  readonly base: string;
  readonly head: string;
  readonly draft: boolean;
  readonly assignMe: boolean;
  // 저장소 PR 템플릿 (.github/·.gitea/PULL_REQUEST_TEMPLATE.md), 없으면 null
  readonly template: { readonly path: string; readonly body: string } | null;
  readonly commits: readonly { readonly shortHash: string; readonly subject: string }[];
  readonly diffStat: readonly { readonly path: string; readonly added: number; readonly deleted: number }[];
  // 사용자 규칙 (CLAUDE.md의 PR 규칙 발췌), 없으면 null
  readonly rules: string | null;
  // 열린 작업 계획 (PR·병합 단계로 보낼 때), 없으면 계획 절 없음
  readonly plan?: PlanPrContext;
};

// 요청에 담을 diff 요약 상한 (긴 목록은 개수만)
const MAX_STAT_LINES = 30;

const toolGuide = (ctx: PrRequestContext): string => {
  const flags = [
    `--base ${ctx.base}`,
    `--head ${ctx.head}`,
    ...(ctx.draft ? ["--draft"] : []),
    ...(ctx.assignMe ? ["--assignee @me"] : []),
  ].join(" ");
  return ctx.tool === "gh"
    ? ctx.mode.kind === "create"
      ? `\`gh pr create ${flags}\`로 PR을 만드세요. 본문은 \`--body-file\`로 넘기세요.`
      : `\`gh pr edit ${ctx.mode.number}\`로 제목·본문을 고치세요.${ctx.assignMe ? " `--add-assignee @me`도 적용하세요." : ""}`
    : ctx.tool === "tea"
      ? ctx.mode.kind === "create"
        ? `\`tea pulls create --base ${ctx.base} --head ${ctx.head}\`로 PR을 만드세요.${ctx.draft ? " 초안은 제목 앞에 `WIP:`를 붙이세요." : ""}${ctx.assignMe ? " 담당자를 본인으로 지정하세요." : ""}`
        : `tea 또는 Gitea 웹 API로 PR #${ctx.mode.number}의 제목·본문을 고치세요.`
      : `설정된 Gitea MCP 도구로 PR을 ${ctx.mode.kind === "create" ? "만드세요" : `#${ctx.mode.number} 수정하세요`} (base ${ctx.base}, head ${ctx.head}${ctx.draft ? ", 초안" : ""}${ctx.assignMe ? ", 담당자 본인" : ""}).`;
};

const statLines = (stat: PrRequestContext["diffStat"]): readonly string[] => {
  const shown = stat.slice(0, MAX_STAT_LINES).map((entry) => `- ${entry.path} (+${entry.added} −${entry.deleted})`);
  const rest = stat.length - shown.length;
  return rest > 0 ? [...shown, `- … 외 ${rest}개 파일`] : shown;
};

// 작업 계획 절: 목표·단계 요약·확정 사항·검사 결과
const planLines = (plan: PlanPrContext): readonly string[] => [
  "## 작업 계획",
  `- 목표: ${plan.goal.replace(/\s*\n\s*/g, " ")}`,
  "- 단계 요약:",
  ...plan.steps.map((step, index) => `  ${index + 1}. ${step.name}${step.summary ? ` — ${step.summary}` : ""}`),
  `- 확정 사항: ${plan.decisions.length > 0 ? plan.decisions.join(" · ") : "없음"}`,
  ...(plan.checks.length > 0
    ? [
        `- 검사 결과${plan.freshness === "stale" ? " (검사 뒤 코드가 바뀜)" : ""}:`,
        ...plan.checks.map(
          (check) =>
            `  - \`${check.command}\` ${check.passed ? "통과" : "실패"}${plan.freshness === "fresh" ? " (지금 코드 기준)" : ""}`,
        ),
      ]
    : ["- 검사 결과: 돌리지 않음"]),
  "Testing · Risk · How to revert 칸을 이 내용으로 채우세요.",
];

/**
 * PR 만들기·수정 요청 (PR-03·04): 메인 대화에 넣을 구조화된 사용자 메시지
 * 앱은 PR API를 직접 부르지 않고 Claude Code가 CLI·MCP로 작업 (PRD 5.6.1 설계 결정)
 */
export const buildPrRequest = (ctx: PrRequestContext): string => {
  const hostName = ctx.host.kind === "gitea" ? "Gitea" : "GitHub";
  const title =
    ctx.mode.kind === "create"
      ? `${hostName} PR을 만들어 주세요.`
      : `${hostName} PR #${ctx.mode.number}의 제목과 본문을 최신 변경에 맞게 고쳐 주세요. (${ctx.mode.url})`;
  const sections: readonly (readonly string[])[] = [
    [title],
    [
      "## 조건",
      `- 저장소: ${ctx.host.hostname}/${ctx.host.owner}/${ctx.host.repo}`,
      `- base: \`${ctx.base}\` ← head: \`${ctx.head}\``,
      `- 초안: ${ctx.draft ? "예" : "아니오"}`,
      `- 담당자: ${ctx.assignMe ? "본인(@me)" : "지정 안 함"}`,
      `- 방법: ${toolGuide(ctx)}`,
    ],
    // 리뷰어가 볼 증거 (CR-07): "완료했다"는 말 대신 실제 실행 결과
    [
      "## 본문에 넣을 증거",
      "- PR 본문을 쓰기 전에 저장소의 검증 명령(CLAUDE.md·package.json 기준)을 실행하고, 실제 명령과 출력 요약을 템플릿의 테스트 항목에 적으세요. 실행하지 못했으면 그렇다고 적으세요.",
      "- 위험도(낮음/중간/높음 + 이유 한 줄)와 되돌리는 방법을 적으세요. 템플릿에 그 항목이 없으면 참고 사항에 적으세요.",
    ],
    ...(ctx.plan ? [planLines(ctx.plan)] : []),
    // 템플릿 안에 ``` 코드 블록이 있어도 깨지지 않게 네 개짜리 펜스
    ctx.template
      ? [
          "## PR 템플릿",
          `\`${ctx.template.path}\` 형식을 정확히 따르세요.`,
          "",
          "````markdown",
          ctx.template.body.trim(),
          "````",
        ]
      : ["## PR 템플릿", "저장소에 템플릿이 없습니다. 사용자 규칙의 기본 양식을 쓰세요."],
    [
      "## 커밋",
      ...(ctx.commits.length > 0
        ? ctx.commits.map((commit) => `- ${commit.shortHash} ${commit.subject}`)
        : ["- (없음)"]),
    ],
    ["## 변경 파일", ...(ctx.diffStat.length > 0 ? statLines(ctx.diffStat) : ["- (없음)"])],
    ...(ctx.rules ? [["## 사용자 규칙 (CLAUDE.md)", ctx.rules.trim()]] : []),
    ["완료하면 PR URL을 한 줄로 알려 주세요."],
  ];
  return sections.map((lines) => lines.join("\n")).join("\n\n");
};

// 대화에 보일 PR 요청 요약 (목업 16-04 "자동 생성 요청"): 보낸 글에서 다시 읽어 지난 대화를 열어도 같게
export type PrRequestSummary = {
  readonly mode: { readonly kind: "create" } | { readonly kind: "edit"; readonly number: number };
  // 요청 첫 줄 ("GitHub PR을 만들어 주세요.")
  readonly title: string;
  readonly hostName: string;
  readonly repo: string;
  readonly base: string;
  readonly head: string;
  readonly draft: boolean;
  readonly assignMe: boolean;
  readonly template: string | null;
  readonly commits: readonly string[];
  readonly files: number;
  // 바뀐 줄 합계 (파일이 많아 일부만 실렸으면 null)
  readonly lines: { readonly added: number; readonly deleted: number } | null;
  readonly rules: boolean;
};

const REQUEST_TITLE = /^(GitHub|Gitea) PR(?:을 만들어 주세요\.| #(\d+)의 제목과 본문을 최신 변경에 맞게 고쳐 주세요\.)/;
// 커밋 목록 바로 뒤에 변경 파일 목록 — 템플릿·규칙 본문에 같은 제목이 있어도 이 짝만 맞음
const REQUEST_LISTS = /\n## 커밋\n((?:- .*(?:\n|$))+)\n## 변경 파일\n((?:- .*(?:\n|$))+)/;
const STAT_LINE = /^- .+ \(\+(\d+) −(\d+)\)$/;
const REST_LINE = /^- … 외 (\d+)개 파일$/;

const listItems = (block: string): readonly string[] =>
  block
    .trim()
    .split("\n")
    .filter((line) => line !== "- (없음)");

/**
 * buildPrRequest가 만든 글 → 요약 (아니면 null)
 * @returns 대화의 "자동 생성 요청" 블록에 보일 값
 */
export const parsePrRequest = (text: string): PrRequestSummary | null => {
  const title = REQUEST_TITLE.exec(text);
  const repo = /^- 저장소: (.+)$/m.exec(text)?.[1];
  const branches = /^- base: `([^`]+)` ← head: `([^`]+)`$/m.exec(text);
  const lists = REQUEST_LISTS.exec(text);
  const stats = lists?.[2] ? listItems(lists[2]) : [];
  const rest = stats.map((line) => REST_LINE.exec(line)?.[1]).find((count) => count !== undefined);
  const numbers = stats.flatMap((line) => {
    const match = STAT_LINE.exec(line);
    return match ? [{ added: Number(match[1]), deleted: Number(match[2]) }] : [];
  });
  return title?.[1] && repo && branches?.[1] && branches[2] && lists?.[1] !== undefined
    ? {
        mode: title[2] ? { kind: "edit", number: Number(title[2]) } : { kind: "create" },
        title: text.split("\n", 1)[0] ?? "",
        hostName: title[1],
        repo,
        base: branches[1],
        head: branches[2],
        draft: /^- 초안: 예$/m.test(text),
        assignMe: /^- 담당자: 본인\(@me\)$/m.test(text),
        template: /^`([^`]+)` 형식을 정확히 따르세요\.$/m.exec(text)?.[1] ?? null,
        commits: listItems(lists[1]).map((line) => line.slice(2).split(" ", 1)[0] ?? ""),
        files: numbers.length + Number(rest ?? 0),
        lines:
          rest === undefined
            ? numbers.reduce((sum, stat) => ({ added: sum.added + stat.added, deleted: sum.deleted + stat.deleted }), {
                added: 0,
                deleted: 0,
              })
            : null,
        rules: text.includes("\n## 사용자 규칙 (CLAUDE.md)\n"),
      }
    : null;
};

// GitHub: /owner/repo/pull/N, Gitea: /owner/repo/pulls/N
const PR_URL = /https?:\/\/[^\s/()<>"'`]+(?:\/[^\s/()<>"'`]+){2,}\/pulls?\/(\d+)/;

/**
 * 실행 결과 텍스트에서 PR URL 추출 (PR-07)
 * @returns 처음 나온 PR URL과 번호, 없으면 null
 */
export const extractPrUrl = (text: string): { readonly url: string; readonly number: number } | null => {
  const match = PR_URL.exec(text);
  return match?.[1] ? { url: match[0], number: Number(match[1]) } : null;
};

// 요청에 담을 사용자 규칙 최대 길이
const MAX_RULES = 6_000;

// 토큰처럼 보이는 문자열 (Slack·API·GitHub 토큰) — 규칙 발췌에 섞여도 Claude에게 보내지 않음
const SECRET = /\b(?:xox[abpors]-[\w-]+|sk-[\w-]{16,}|gh[pousr]_\w{16,}|github_pat_\w{16,})/g;

// PR 규칙 절 제목: "PR"·"Pull Request"와 작성·규칙·양식·템플릿이 함께 있는 제목
const isPrRulesHeading = (title: string): boolean =>
  /\bPR\b|pull request/i.test(title) && /작성|규칙|양식|템플릿|rule|template|guideline/i.test(title);

/**
 * CLAUDE.md에서 PR 규칙 절만 발췌 (PR-04): 해당 제목부터 같거나 높은 단계의 다음 제목 전까지
 * 토큰처럼 보이는 값은 가리고, 길면 자름
 * @returns 없으면 null
 */
export const extractPrRules = (markdown: string): string | null => {
  const lines = markdown.split("\n");
  // 코드 펜스(```) 안의 "## …"는 제목이 아님 (규칙에 PR 양식 예시가 들어 있는 경우)
  const inFence = lines.reduce<readonly boolean[]>((acc, line) => {
    const previous = acc.at(-1) ?? false;
    const toggles = /^\s*(```|~~~)/.test(line);
    return [...acc, toggles ? !previous : previous];
  }, []);
  const headings = lines
    .map((line, index) => ({ index, match: inFence[index] ? null : /^(#{1,6})\s+(.*)$/.exec(line) }))
    .flatMap(({ index, match }) =>
      match?.[1] && match[2] !== undefined ? [{ index, level: match[1].length, title: match[2] }] : [],
    );
  const sections = headings
    .filter((heading) => isPrRulesHeading(heading.title))
    // 이미 앞 절에 포함된 하위 제목은 건너뜀
    .filter(
      (heading, i, all) => !all.slice(0, i).some((outer) => outer.level < heading.level && outer.index < heading.index),
    )
    .map((heading) => {
      const end =
        headings.find((next) => next.index > heading.index && next.level <= heading.level)?.index ?? lines.length;
      return lines.slice(heading.index, end).join("\n").trim();
    });
  const text = sections.join("\n\n").replace(SECRET, "[숨김]");
  return text ? (text.length > MAX_RULES ? `${text.slice(0, MAX_RULES)}\n… (생략)` : text) : null;
};

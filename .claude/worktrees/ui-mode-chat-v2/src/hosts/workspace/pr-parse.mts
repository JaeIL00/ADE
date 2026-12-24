import type { GitHost, GitHostKind, PullRequestInfo } from "#shared/domain/pr.mts";

// scp 형식 (git@host:owner/repo.git)
const SCP_LIKE = /^[\w.-]+@([^:/]+):(.+)$/;

// 경로 → owner/repo (하위 그룹은 owner에 포함, .git 제거)
const splitRepoPath = (path: string): { readonly owner: string; readonly repo: string } | null => {
  const parts = path
    .replace(/^\/+|\/+$/g, "")
    .replace(/\.git$/, "")
    .split("/")
    .filter(Boolean);
  const repo = parts.at(-1);
  return repo && parts.length >= 2 ? { owner: parts.slice(0, -1).join("/"), repo } : null;
};

// 호스트 이름 → 종류 (Gitea는 설정 도메인, 포트 포함 표기도 허용)
const kindOf = (hostname: string, port: string, giteaDomains: readonly string[]): GitHostKind | null => {
  const domains = giteaDomains.map((domain) =>
    domain
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/\/+$/, ""),
  );
  const gitea = domains.includes(hostname) || (port !== "" && domains.includes(`${hostname}:${port}`));
  const github = hostname === "github.com" || hostname.startsWith("github.") || hostname.startsWith("ghe.");
  return gitea ? "gitea" : github ? "github" : null;
};

// URL 형식 파싱 (https·http·ssh·git), 실패하면 null
const parseUrl = (
  remote: string,
): { readonly hostname: string; readonly port: string; readonly path: string } | null => {
  const scp = remote.includes("://") ? null : SCP_LIKE.exec(remote);
  const url = scp ? null : URL.canParse(remote) ? new URL(remote) : null;
  return scp
    ? { hostname: (scp[1] ?? "").toLowerCase(), port: "", path: scp[2] ?? "" }
    : url && url.hostname
      ? { hostname: url.hostname.toLowerCase(), port: url.port, path: decodeURIComponent(url.pathname) }
      : null;
};

/**
 * 원격 URL → 호스트 (PR-01): github.com·GitHub Enterprise → GitHub, 설정의 Gitea 도메인 → Gitea
 * @returns 해석할 수 없으면 null, 지원하지 않는 호스트는 kind null
 */
export const detectGitHost = (remoteUrl: string, giteaDomains: readonly string[]): GitHost | null => {
  const parsed = parseUrl(remoteUrl.trim());
  const repoPath = parsed ? splitRepoPath(parsed.path) : null;
  return parsed && repoPath
    ? { kind: kindOf(parsed.hostname, parsed.port, giteaDomains), hostname: parsed.hostname, ...repoPath }
    : null;
};

// gh statusCheckRollup 항목 (CheckRun·StatusContext)
type GhCheck = {
  readonly status?: string;
  readonly conclusion?: string;
  readonly state?: string;
  // CheckRun은 name, StatusContext는 context
  readonly name?: string;
  readonly context?: string;
};

const PASSED = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);
const FAILED = new Set(["FAILURE", "ERROR", "CANCELLED", "TIMED_OUT", "ACTION_REQUIRED", "STARTUP_FAILURE"]);

// 체크 결과 하나 → 분류
const checkResult = (check: GhCheck): "passed" | "failed" | "pending" => {
  const outcome = (check.conclusion || check.state || "").toUpperCase();
  return PASSED.has(outcome) ? "passed" : FAILED.has(outcome) ? "failed" : "pending";
};

const summarizeChecks = (checks: readonly GhCheck[]): PullRequestInfo["checks"] =>
  checks.length === 0
    ? null
    : {
        ...checks.reduce((acc, check) => ({ ...acc, [checkResult(check)]: acc[checkResult(check)] + 1 }), {
          passed: 0,
          failed: 0,
          pending: 0,
        }),
        // 같은 이름이 여러 번(워크플로 재실행) 나와도 한 번
        failedNames: [
          ...new Set(
            checks
              .filter((check) => checkResult(check) === "failed")
              .flatMap((check) => ((check.name ?? check.context) ? [check.name ?? check.context ?? ""] : [])),
          ),
        ],
      };

const REVIEW: Readonly<Record<string, PullRequestInfo["review"]>> = {
  APPROVED: "approved",
  CHANGES_REQUESTED: "changesRequested",
  REVIEW_REQUIRED: "required",
};

type GhPr = {
  readonly number: number;
  readonly title: string;
  readonly state: string;
  readonly isDraft?: boolean;
  readonly url: string;
  readonly statusCheckRollup?: readonly GhCheck[] | null;
  readonly reviewDecision?: string | null;
};

/** `gh pr view --json number,title,state,isDraft,url,statusCheckRollup,reviewDecision` 출력 → PR */
export const parseGhPr = (json: string): PullRequestInfo => {
  const pr = JSON.parse(json) as GhPr;
  const state = pr.state.toUpperCase();
  return {
    number: pr.number,
    title: pr.title,
    state: state === "MERGED" ? "merged" : state === "CLOSED" ? "closed" : pr.isDraft ? "draft" : "open",
    url: pr.url,
    checks: summarizeChecks(pr.statusCheckRollup ?? []),
    review: REVIEW[pr.reviewDecision ?? ""] ?? null,
  };
};

type TeaPr = {
  readonly index: string;
  readonly title: string;
  readonly state: string;
  readonly url: string;
  readonly head: string;
};

// Gitea 초안 표기 (제목 접두어)
const WIP = /^\s*(\[wip\]|wip:|\[draft\]|draft:)/i;

/**
 * `tea pulls list --output json --fields index,title,state,url,head` → 브랜치의 열린 PR
 * @returns 없으면 null
 */
export const parseTeaPrs = (json: string, branch: string): PullRequestInfo | null => {
  const found = (JSON.parse(json) as readonly TeaPr[]).find((pr) => pr.head === branch);
  return found
    ? {
        number: Number(found.index),
        title: found.title,
        state:
          found.state === "merged"
            ? "merged"
            : found.state === "closed"
              ? "closed"
              : WIP.test(found.title)
                ? "draft"
                : "open",
        url: found.url,
        checks: null,
        review: null,
      }
    : null;
};

export type CliFailure = "notFound" | "unauthenticated" | "noPr" | "failed";

const UNAUTHENTICATED = [
  /gh auth login/i,
  /not logged in/i,
  /authentication/i,
  /no gitea login/i,
  /login.*not found/i,
  /HTTP 401/,
];
const NO_PR = [/no pull requests? found/i, /no open pull requests/i];

/** CLI 실패 → 분류 (PR-06: 인증 없음은 터미널 로그인 안내) */
export const classifyCliFailure = (code: number | string | null, stderr: string): CliFailure =>
  code === "ENOENT"
    ? "notFound"
    : NO_PR.some((pattern) => pattern.test(stderr))
      ? "noPr"
      : UNAUTHENTICATED.some((pattern) => pattern.test(stderr))
        ? "unauthenticated"
        : "failed";

/** MCP 설정(JSON)에 Gitea 서버가 있는지 (서버 이름만 보고 값은 읽지 않음) */
export const hasGiteaMcp = (json: string): boolean => {
  const parsed = ((): unknown => {
    try {
      return JSON.parse(json);
    } catch {
      return null;
    }
  })();
  const servers =
    parsed && typeof parsed === "object" && "mcpServers" in parsed
      ? (parsed as { mcpServers: unknown }).mcpServers
      : null;
  return servers !== null && typeof servers === "object" && Object.keys(servers).some((name) => /gitea/i.test(name));
};

import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { GitHost, PrCli, PrLookup } from "#shared/domain/pr.mts";
import { type IpcResult, ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import { runGit } from "./git/run.mts";
import { classifyCliFailure, detectGitHost, hasGiteaMcp, parseGhPr, parseTeaPrs } from "./pr-parse.mts";

type CliOutput =
  | { readonly ok: true; readonly stdout: string }
  | { readonly ok: false; readonly code: number | string | null; readonly stderr: string };

const GH_FIELDS = "number,title,state,isDraft,url,statusCheckRollup,reviewDecision";
const TEA_FIELDS = "index,title,state,url,head";
const CLI_TIMEOUT_MS = 20_000;

// gh·tea 실행 (셸 없이, 프롬프트·업데이트 알림 끔). 인증은 사용자 CLI 설정 그대로 (PR-06)
const runCli = (cli: PrCli, args: readonly string[], cwd: string): Promise<CliOutput> =>
  new Promise((resolve) => {
    execFile(
      cli,
      args,
      {
        cwd,
        env: { ...process.env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", NO_COLOR: "1" },
        timeout: CLI_TIMEOUT_MS,
        maxBuffer: 8 * 1024 * 1024,
        encoding: "utf8",
      },
      (error, stdout, stderr) => {
        const code = (error as (NodeJS.ErrnoException & { code?: number | string }) | null)?.code ?? null;
        resolve(error ? { ok: false, code, stderr: stderr || error.message } : { ok: true, stdout });
      },
    );
  });

// git 출력 한 줄 (실패하면 빈 문자열)
const gitLine = async (root: string, args: readonly string[]): Promise<string> => {
  const result = await runGit(root, args);
  return result.ok ? result.value.stdout.trim() : "";
};

// 현재 브랜치의 upstream 원격 → origin → 첫 원격
export const remoteName = async (root: string): Promise<string> => {
  const upstream = await gitLine(root, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
  const remotes = (await gitLine(root, ["remote"])).split("\n").filter(Boolean);
  const fromUpstream = remotes.find((remote) => upstream.startsWith(`${remote}/`));
  return fromUpstream ?? (remotes.includes("origin") ? "origin" : (remotes[0] ?? ""));
};

// 프로젝트·사용자 MCP 설정에 Gitea 서버가 있는지 (서버 이름만 확인)
const detectGiteaMcp = async (root: string): Promise<boolean> => {
  const files = [join(root, ".mcp.json"), join(homedir(), ".claude.json")];
  const found = await Promise.all(files.map((file) => readFile(file, "utf8").then(hasGiteaMcp, () => false)));
  return found.some(Boolean);
};

// CLI 실패 → 안내 상태
const failureOf = async (
  root: string,
  host: GitHost,
  cli: PrCli,
  code: number | string | null,
  stderr: string,
): Promise<PrLookup> => {
  const kind = classifyCliFailure(code, stderr);
  return kind === "notFound"
    ? { status: "cliMissing", host, cli, giteaMcp: cli === "tea" && (await detectGiteaMcp(root)) }
    : kind === "noPr"
      ? { status: "none", host }
      : kind === "unauthenticated"
        ? { status: "unauthenticated", host, cli }
        : { status: "failed", host, message: stderr.trim().split("\n").slice(0, 4).join("\n") };
};

const lookupGithub = async (root: string, host: GitHost): Promise<PrLookup> => {
  const result = await runCli("gh", ["pr", "view", "--json", GH_FIELDS], root);
  return result.ok
    ? { status: "found", host, pr: parseGhPr(result.stdout) }
    : failureOf(root, host, "gh", result.code, result.stderr);
};

const lookupGitea = async (root: string, host: GitHost, remote: string): Promise<PrLookup> => {
  const branch = await gitLine(root, ["symbolic-ref", "--short", "HEAD"]);
  const result = branch
    ? await runCli(
        "tea",
        ["pulls", "list", "--output", "json", "--fields", TEA_FIELDS, "--state", "open", "--remote", remote],
        root,
      )
    : null;
  const pr = result?.ok ? parseTeaPrs(result.stdout, branch) : null;
  return !result
    ? { status: "none", host }
    : result.ok
      ? pr
        ? { status: "found", host, pr }
        : { status: "none", host }
      : failureOf(root, host, "tea", result.code, result.stderr);
};

/**
 * 현재 브랜치의 PR 조회 (PR-01·02·06, 읽기 전용)
 * @param giteaDomains - 설정의 Gitea 도메인
 */
export const lookupPr = async (root: string, giteaDomains: readonly string[]): Promise<IpcResult<PrLookup>> => {
  const remote = await remoteName(root);
  const url = remote ? await gitLine(root, ["remote", "get-url", remote]) : "";
  const host = url ? detectGitHost(url, giteaDomains) : null;
  return ok(
    !url
      ? { status: "noRemote" }
      : !host
        ? { status: "unsupported", host: { kind: null, hostname: url, owner: "", repo: "" } }
        : host.kind === "github"
          ? await lookupGithub(root, host)
          : host.kind === "gitea"
            ? await lookupGitea(root, host, remote)
            : { status: "unsupported", host },
  );
};

// gh 쓰기 명령 결과 → IpcResult (실패 문구는 gh가 준 첫 줄)
const cliResult = (result: CliOutput, action: string): IpcResult<Record<string, never>> =>
  result.ok
    ? ok({})
    : err(
        ipcError(
          "HANDLER_FAILED",
          `${action}하지 못했습니다. ${result.code === "ENOENT" ? "GitHub CLI(gh)를 설치하세요." : (result.stderr.trim().split("\n")[0] ?? "")}`,
        ),
      );

/**
 * ADE 병합 버튼 (Q-1 확정, 결정 D-1): 확인한 커밋이 PR 끝일 때만 병합 (--match-head-commit)
 * 에이전트는 이 명령을 실행할 수 없음 (R0 차단) — 사람이 시트에서 누를 때만
 * @param method - 저장소 병합 방식 (no-ff → merge 커밋, squash)
 */
export const mergePr = async (
  root: string,
  number: number,
  method: "no-ff" | "squash",
): Promise<IpcResult<Record<string, never>>> => {
  const head = await gitLine(root, ["rev-parse", "HEAD"]);
  return head
    ? cliResult(
        await runCli(
          "gh",
          ["pr", "merge", String(number), method === "squash" ? "--squash" : "--merge", "--match-head-commit", head],
          root,
        ),
        "PR을 병합",
      )
    : err(ipcError("HANDLER_FAILED", "지금 커밋을 읽지 못했습니다."));
};

// 막힌 병합을 우회한 사유를 PR에 남김 (Q-1: 사유는 PR 댓글과 작업 기록에)
export const commentPr = async (
  root: string,
  number: number,
  body: string,
): Promise<IpcResult<Record<string, never>>> =>
  cliResult(await runCli("gh", ["pr", "comment", String(number), "--body", body], root), "PR에 댓글을 남기");

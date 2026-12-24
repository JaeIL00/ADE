import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { extractPrRules } from "#shared/domain/pr-request.mts";
import type { IpcResult } from "#shared/ipc/rpc.mts";
import { ok } from "#shared/result.mts";
import { parseNumstat } from "./git/parsers.mts";
import { runGit } from "./git/run.mts";
import { remoteName } from "./pr.mts";

// PR 요청에 담을 저장소 정보 (M4-10, PR-04·05)
export type PrContext = {
  readonly remote: string;
  readonly head: string;
  readonly branches: readonly string[];
  readonly base: string;
  readonly commits: readonly { readonly shortHash: string; readonly subject: string }[];
  readonly diffStat: readonly { readonly path: string; readonly added: number; readonly deleted: number }[];
  readonly template: { readonly path: string; readonly body: string } | null;
  readonly rules: string | null;
};

// 저장소 PR 템플릿 위치 (GitHub·Gitea)
const TEMPLATE_PATHS = [
  ".github/PULL_REQUEST_TEMPLATE.md",
  ".github/pull_request_template.md",
  ".gitea/PULL_REQUEST_TEMPLATE.md",
  ".gitea/pull_request_template.md",
  "PULL_REQUEST_TEMPLATE.md",
  "docs/PULL_REQUEST_TEMPLATE.md",
];

const lines = async (root: string, args: readonly string[]): Promise<readonly string[]> => {
  const result = await runGit(root, args);
  return result.ok
    ? result.value.stdout
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
    : [];
};

const readText = (path: string): Promise<string | null> => readFile(path, "utf8").catch(() => null);

// 원격 기본 브랜치 → main·master·develop → 첫 브랜치
export const defaultBase = async (root: string, remote: string, branches: readonly string[]): Promise<string> => {
  const [originHead = ""] = remote ? await lines(root, ["symbolic-ref", "--short", `refs/remotes/${remote}/HEAD`]) : [];
  const fromRemote = originHead.startsWith(`${remote}/`) ? originHead.slice(remote.length + 1) : "";
  return fromRemote || ["main", "master", "develop"].find((name) => branches.includes(name)) || (branches[0] ?? "main");
};

/**
 * PR 확인 시트·요청 정보 (M4-10): base 후보, 커밋 목록, diff 요약, 템플릿, CLAUDE.md PR 규칙
 * @param requestedBase - 시트에서 고른 base (없으면 기본 브랜치)
 */
export const preparePr = async (
  root: string,
  requestedBase: string | null,
  // 사용자 CLAUDE.md 위치 (테스트에서 대체)
  home = homedir(),
): Promise<IpcResult<PrContext>> => {
  const remote = await remoteName(root);
  const [head = ""] = await lines(root, ["symbolic-ref", "--short", "HEAD"]);
  const remoteBranches = remote
    ? (await lines(root, ["for-each-ref", "--format=%(refname:short)", `refs/remotes/${remote}`]))
        .map((ref) => ref.slice(remote.length + 1))
        .filter((name) => name && name !== "HEAD")
    : [];
  const branches = (
    remoteBranches.length > 0
      ? remoteBranches
      : await lines(root, ["for-each-ref", "--format=%(refname:short)", "refs/heads"])
  ).filter((name) => name !== head);
  const base = requestedBase ?? (await defaultBase(root, remote, branches));
  // 원격 base가 있으면 그것과 비교 (푸시 전 로컬 base는 낡을 수 있음)
  const baseRef = remoteBranches.includes(base) ? `${remote}/${base}` : base;
  const commits = (await lines(root, ["log", "--format=%h%x09%s", `${baseRef}..HEAD`])).map((line) => {
    const [shortHash = "", ...subject] = line.split("\t");
    return { shortHash, subject: subject.join("\t") };
  });
  const stat = await runGit(root, ["diff", "--numstat", "-z", `${baseRef}...HEAD`]);
  const templates = await Promise.all(
    TEMPLATE_PATHS.map(async (path) => ({ path, body: await readText(join(root, path)) })),
  );
  const template = templates.find((entry) => entry.body !== null);
  const claudeFiles = await Promise.all([join(root, "CLAUDE.md"), join(home, ".claude", "CLAUDE.md")].map(readText));
  const rules = claudeFiles
    .flatMap((text) => (text ? [extractPrRules(text)] : []))
    .filter(Boolean)
    .join("\n\n");
  return ok({
    remote,
    head,
    branches,
    base,
    commits,
    diffStat: stat.ok
      ? parseNumstat(stat.value.stdout).map(({ path, added, deleted }) => ({ path, added, deleted }))
      : [],
    template: template?.body ? { path: template.path, body: template.body } : null,
    rules: rules || null,
  });
};

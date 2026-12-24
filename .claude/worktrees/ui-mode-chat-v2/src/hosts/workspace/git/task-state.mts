import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { IpcResult } from "#shared/ipc/rpc.mts";
import { ok } from "#shared/result.mts";
import { remoteName } from "../pr.mts";
import { runGit } from "./run.mts";

// 작업 프로세스가 보는 git 사실 (목업 23-G): 작업 트리 지문, 기준 대비 바뀐 파일, scripts 변경
export type TaskGitState = {
  // 커밋하지 않은 변경까지 담은 트리 해시 (증거를 이 값에 묶음, 읽을 수 없으면 null)
  readonly tree: string | null;
  // 기준 브랜치와의 공통 조상 대비 바뀐 파일 (커밋 전 변경·새 파일 포함)
  readonly changed: readonly string[];
  readonly scriptsChanged: boolean;
  // 지금 package.json scripts 이름 (규칙 기준이 쓸 명령)
  readonly scripts: readonly string[];
  readonly uncommitted: boolean;
  readonly hasRemote: boolean;
  readonly mergeBase: string | null;
  // 지금 커밋 (PR 리뷰 대상, 커밋이 없으면 null)
  readonly head: string | null;
};

const MAX_CHANGED = 500;

const stdoutOf = async (
  root: string,
  args: readonly string[],
  env?: Record<string, string>,
): Promise<string | null> => {
  const result = await runGit(root, args, env ? { env } : {});
  return result.ok ? result.value.stdout : null;
};
const linesOf = (text: string | null): readonly string[] =>
  (text ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

// package.json 글 → scripts (읽을 수 없으면 빈 객체)
export const scriptsOf = (text: string | null): Readonly<Record<string, string>> => {
  try {
    const scripts = (JSON.parse(text ?? "{}") as { scripts?: unknown }).scripts;
    return scripts && typeof scripts === "object" ? (scripts as Record<string, string>) : {};
  } catch {
    return {};
  }
};

// 진짜 인덱스를 복사한 임시 인덱스에 전부 올려 트리 해시 (진짜 인덱스·작업 트리는 건드리지 않음)
const workingTreeOf = async (root: string): Promise<string | null> => {
  const indexPath = linesOf(await stdoutOf(root, ["rev-parse", "--git-path", "index"]))[0];
  const dir = await mkdtemp(join(tmpdir(), "ade-tree-"));
  const temp = join(dir, "index");
  try {
    // 처음 커밋 전 저장소는 인덱스가 없을 수 있음 (빈 인덱스에서 시작)
    indexPath && (await copyFile(resolve(root, indexPath), temp).catch(() => undefined));
    const env = { GIT_INDEX_FILE: temp };
    const added = await stdoutOf(root, ["add", "-A"], env);
    return added === null ? null : (linesOf(await stdoutOf(root, ["write-tree"], env))[0] ?? null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

// 기준 ref: 원격에 있으면 원격 쪽 (로컬 기준은 낡았을 수 있음)
const baseRefOf = async (root: string, remote: string, base: string): Promise<string | null> => {
  const candidates = remote ? [`${remote}/${base}`, base] : [base];
  const found = await Promise.all(
    candidates.map(async (ref) => ((await stdoutOf(root, ["rev-parse", "--verify", "--quiet", ref])) ? ref : null)),
  );
  return found.find((ref) => ref !== null) ?? null;
};

/**
 * @param base - 작업 공간 기준 브랜치 (모르면 null → 변경 경로·scripts 비교 없음)
 */
export const gitTaskState = async (root: string, base: string | null): Promise<IpcResult<TaskGitState>> => {
  const remote = await remoteName(root);
  const baseRef = base ? await baseRefOf(root, remote, base) : null;
  const mergeBase = baseRef ? linesOf(await stdoutOf(root, ["merge-base", baseRef, "HEAD"]))[0] : undefined;
  const [tree, diffed, untracked, status, current, before, head] = await Promise.all([
    workingTreeOf(root),
    // 기준을 모르면 커밋 전 변경만 (HEAD 대비)
    stdoutOf(root, ["diff", "--name-only", mergeBase ?? "HEAD"]),
    stdoutOf(root, ["ls-files", "--others", "--exclude-standard"]),
    stdoutOf(root, ["status", "--porcelain"]),
    readFile(join(root, "package.json"), "utf8").catch(() => null),
    mergeBase ? stdoutOf(root, ["show", `${mergeBase}:package.json`]) : Promise.resolve(null),
    stdoutOf(root, ["rev-parse", "--verify", "-q", "HEAD"]),
  ]);
  const scripts = scriptsOf(current);
  return ok({
    tree,
    changed: [...new Set([...linesOf(diffed), ...linesOf(untracked)])].slice(0, MAX_CHANGED),
    scriptsChanged: mergeBase !== undefined && JSON.stringify(scriptsOf(before)) !== JSON.stringify(scripts),
    scripts: Object.keys(scripts),
    uncommitted: linesOf(status).length > 0,
    hasRemote: remote !== "",
    mergeBase: mergeBase ?? null,
    head: linesOf(head)[0] ?? null,
  });
};

/**
 * 병합 뒤 감시 (R3): 기준 브랜치에서 since 이후의 되돌림 커밋 제목 (원격 추적 브랜치가 있으면 그쪽)
 * shortcut: fetch는 하지 않음 — 원격의 되돌림은 다음 fetch·pull 뒤에 보임
 */
export const gitRevertsSince = async (
  root: string,
  base: string,
  since: number,
): Promise<IpcResult<{ readonly subjects: readonly string[] }>> => {
  const ref = await baseRefOf(root, await remoteName(root), base);
  const log = ref
    ? await stdoutOf(root, [
        "log",
        ref,
        `--since=@${Math.floor(since / 1000)}`,
        "--format=%s",
        "--grep=^Revert ",
        "--max-count=50",
      ])
    : null;
  return ok({ subjects: linesOf(log) });
};

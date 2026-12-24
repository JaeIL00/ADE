import { execFileSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { CommitRefSchema } from "#shared/domain/git.mts";
import { gitStatus } from "./status.mts";
import {
  gitBlame,
  gitCommit,
  gitDiff,
  gitDiffStat,
  gitLineStat,
  gitDiscard,
  gitInit,
  gitLog,
  gitPull,
  gitPublishTarget,
  gitPush,
  pickPublishRemote,
  redactRemoteUrl,
  gitBranches,
  gitCommitFiles,
  gitStageHunk,
  gitRevertHunk,
  gitCreateBranch,
  gitSwitch,
  gitHunks,
  gitShow,
  gitStage,
  gitStagedDiff,
  gitUnstage,
  NO_AUTHOR_EMAIL,
  gitAuthoredLines,
  parseAuthoredNumstat,
} from "./commands.mts";

const p = (path: string): ProjectPath => path as ProjectPath;
const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "user.email=t@t", "-c", "user.name=t", ...args], {
    cwd,
    encoding: "utf8",
  });
const ctx = { root: "", remote: "" };

// 작업 저장소 + bare 원격 (첫 커밋·푸시 완료)
beforeEach(async () => {
  const base = await mkdtemp(join(tmpdir(), "ade-gitcmd-"));
  ctx.remote = join(base, "remote.git");
  ctx.root = join(base, "work");
  git(base, "init", "-q", "--bare", "-b", "main", ctx.remote);
  await mkdir(ctx.root);
  git(ctx.root, "init", "-q", "-b", "main");
  git(ctx.root, "config", "user.email", "t@t");
  git(ctx.root, "config", "user.name", "t");
  git(ctx.root, "remote", "add", "origin", ctx.remote);
  await writeFile(join(ctx.root, "a.ts"), "a\n");
  git(ctx.root, "add", ".");
  git(ctx.root, "commit", "-qm", "init");
  git(ctx.root, "push", "-q", "-u", "origin", "main");
});

const files = async () => {
  const status = await gitStatus(ctx.root);
  return status.ok && "files" in status.value ? status.value.files : [];
};

describe("Git 명령 (임시 저장소 + bare 원격)", () => {
  it("stage·unstage: 한글·따옴표 파일명도 해당 파일에만 적용 (RF4)", async () => {
    await writeFile(join(ctx.root, "한글 파일.ts"), "x");
    await writeFile(join(ctx.root, 'a"b.ts'), "y");
    expect((await gitStage(ctx.root, [p("한글 파일.ts")])).ok).toBe(true);
    const staged = await files();
    expect(staged.find((file) => file.path === "한글 파일.ts")).toMatchObject({ index: "added" });
    expect(staged.find((file) => file.path === 'a"b.ts')).toMatchObject({ worktree: "untracked" });
    expect((await gitUnstage(ctx.root, [p("한글 파일.ts")])).ok).toBe(true);
    expect((await files()).find((file) => file.path === "한글 파일.ts")).toMatchObject({ worktree: "untracked" });
  });

  it("discard: 수정 파일은 되돌리고 untracked 파일은 삭제, 다른 파일은 그대로", async () => {
    await writeFile(join(ctx.root, "a.ts"), "changed\n");
    await writeFile(join(ctx.root, "new.ts"), "n");
    await writeFile(join(ctx.root, "keep.ts"), "k");
    expect((await gitDiscard(ctx.root, [p("a.ts"), p("new.ts")])).ok).toBe(true);
    expect(await readFile(join(ctx.root, "a.ts"), "utf8")).toBe("a\n");
    expect((await files()).map((file) => file.path)).toEqual(["keep.ts"]);
  });

  it("discard: 대괄호 파일명을 패턴으로 읽지 않아 이웃 파일은 그대로", async () => {
    await mkdir(join(ctx.root, "pages"));
    await writeFile(join(ctx.root, "pages/[id].tsx"), "new");
    await writeFile(join(ctx.root, "pages/i.tsx"), "keep");
    expect((await gitDiscard(ctx.root, [p("pages/[id].tsx")])).ok).toBe(true);
    expect((await files()).map((file) => file.path)).toEqual(["pages/i.tsx"]);
  });

  it("diff: 수정·staged·untracked 파일", async () => {
    await writeFile(join(ctx.root, "a.ts"), "a\nb\n");
    expect(await gitDiff(ctx.root, p("a.ts"), false)).toMatchObject({ ok: true, value: expect.stringContaining("+b") });
    await writeFile(join(ctx.root, "new.ts"), "hello\n");
    expect(await gitDiff(ctx.root, p("new.ts"), false)).toMatchObject({
      ok: true,
      value: expect.stringContaining("+hello"),
    });
    git(ctx.root, "add", "a.ts");
    expect(await gitDiff(ctx.root, p("a.ts"), true)).toMatchObject({ ok: true, value: expect.stringContaining("+b") });
  });

  it("diffStat: HEAD 대비 추가·삭제 수", async () => {
    await writeFile(join(ctx.root, "a.ts"), "x\ny\n");
    expect(await gitDiffStat(ctx.root, [p("a.ts")])).toEqual({
      ok: true,
      value: [{ path: "a.ts", added: 2, deleted: 1, binary: false }],
    });
  });

  it("discard(staged): stage한 새 파일은 삭제, 기존 파일은 인덱스·작업 트리 모두 HEAD로", async () => {
    await writeFile(join(ctx.root, "new.ts"), "n");
    await writeFile(join(ctx.root, "a.ts"), "changed\n");
    await gitStage(ctx.root, [p("new.ts"), p("a.ts")]);
    expect(await gitDiscard(ctx.root, [p("new.ts"), p("a.ts")], true)).toEqual({ ok: true, value: {} });
    expect(git(ctx.root, "status", "--porcelain").trim()).toBe("");
    expect(await readFile(join(ctx.root, "a.ts"), "utf8")).not.toBe("changed\n");
  });

  it("lineStat: Staged는 HEAD ↔ 인덱스, Changes는 인덱스 ↔ 작업 트리 + 새 파일", async () => {
    await writeFile(join(ctx.root, "a.ts"), "a\nb\n");
    git(ctx.root, "add", "a.ts");
    await writeFile(join(ctx.root, "a.ts"), "c\n");
    await writeFile(join(ctx.root, "new.ts"), "1\n2\n3\n");
    expect(await gitLineStat(ctx.root)).toEqual({
      ok: true,
      value: {
        staged: [{ path: "a.ts", added: 1, deleted: 0, binary: false }],
        changes: [
          { path: "a.ts", added: 1, deleted: 2, binary: false },
          { path: "new.ts", added: 3, deleted: 0, binary: false },
        ],
      },
    });
  });

  it("diffStat: 새 파일이 많아도 입력 순서대로 모두 계산", async () => {
    const names = Array.from({ length: 30 }, (_, index) => `n${String(index).padStart(2, "0")}.ts`);
    await Promise.all(names.map((name, index) => writeFile(join(ctx.root, name), "x\n".repeat(index + 1))));
    const result = await gitDiffStat(ctx.root, names.map(p));
    expect(result).toEqual({
      ok: true,
      value: names.map((name, index) => ({ path: name, added: index + 1, deleted: 0, binary: false })),
    });
  });

  it("diffStat: 새로 만든 파일은 빈 파일과 비교", async () => {
    await mkdir(join(ctx.root, "src"), { recursive: true });
    await writeFile(join(ctx.root, "src", "new.ts"), "1\n2\n3\n");
    expect(await gitDiffStat(ctx.root, [p("src/new.ts")])).toEqual({
      ok: true,
      value: [{ path: "src/new.ts", added: 3, deleted: 0, binary: false }],
    });
  });

  it("commit·log: 해시와 최근 커밋, 커밋할 것이 없으면 GIT_NOTHING_TO_COMMIT", async () => {
    await writeFile(join(ctx.root, "b.ts"), "b");
    await gitStage(ctx.root, [p("b.ts")]);
    const committed = await gitCommit(ctx.root, "[feat] b 추가", false);
    expect(committed.ok && committed.value.hash).toMatch(/^[0-9a-f]{40}$/);
    expect(await gitLog(ctx.root)).toMatchObject({
      ok: true,
      value: [{ subject: "[feat] b 추가" }, { subject: "init" }],
    });
    expect(await gitCommit(ctx.root, "empty", false)).toMatchObject({
      ok: false,
      error: { code: "GIT_NOTHING_TO_COMMIT" },
    });
  });

  it("pre-commit hook 실패는 GIT_HOOK_FAILED + hook 출력", async () => {
    const hook = join(ctx.root, ".git", "hooks", "pre-commit");
    await writeFile(hook, "#!/bin/sh\necho 'lint: 2 problems' >&2\nexit 1\n");
    await chmod(hook, 0o755);
    await writeFile(join(ctx.root, "b.ts"), "b");
    await gitStage(ctx.root, [p("b.ts")]);
    const result = await gitCommit(ctx.root, "x", false);
    expect(result).toMatchObject({ ok: false, error: { code: "GIT_HOOK_FAILED" } });
    expect(!result.ok && result.error.message).toContain("lint: 2 problems");
  });

  it("push: 성공, 원격이 앞서 있으면 GIT_PUSH_REJECTED", async () => {
    await writeFile(join(ctx.root, "b.ts"), "b");
    git(ctx.root, "add", ".");
    git(ctx.root, "commit", "-qm", "b");
    expect((await gitPush(ctx.root, false)).ok).toBe(true);

    // 다른 클론이 먼저 푸시
    const other = join(ctx.root, "..", "other");
    git(join(ctx.root, ".."), "clone", "-q", ctx.remote, other);
    await writeFile(join(other, "c.ts"), "c");
    git(other, "add", ".");
    git(other, "-c", "user.email=o@o", "-c", "user.name=o", "commit", "-qm", "c");
    git(other, "push", "-q");

    await writeFile(join(ctx.root, "d.ts"), "d");
    git(ctx.root, "add", ".");
    git(ctx.root, "commit", "-qm", "d");
    expect(await gitPush(ctx.root, false)).toMatchObject({ ok: false, error: { code: "GIT_PUSH_REJECTED" } });
  });

  it("pull: 최신이면 updated false, 원격이 앞서면 fast-forward, 갈라지면 합치지 않고 실패 (GT-08)", async () => {
    expect(await gitPull(ctx.root)).toEqual({ ok: true, value: { updated: false } });

    // 다른 클론이 먼저 푸시
    const other = join(ctx.root, "..", "other");
    git(join(ctx.root, ".."), "clone", "-q", ctx.remote, other);
    await writeFile(join(other, "c.ts"), "c");
    git(other, "add", ".");
    git(other, "commit", "-qm", "c");
    git(other, "push", "-q");
    expect(await gitPull(ctx.root)).toEqual({ ok: true, value: { updated: true } });
    expect(await readFile(join(ctx.root, "c.ts"), "utf8")).toBe("c");

    await writeFile(join(other, "d.ts"), "d");
    git(other, "add", ".");
    git(other, "commit", "-qm", "d");
    git(other, "push", "-q");
    await writeFile(join(ctx.root, "e.ts"), "e");
    git(ctx.root, "add", ".");
    git(ctx.root, "commit", "-qm", "e");
    const head = git(ctx.root, "rev-parse", "HEAD");
    const diverged = await gitPull(ctx.root);
    expect(diverged).toMatchObject({ ok: false, error: { code: "GIT_FAILED" } });
    expect(!diverged.ok && diverged.error.message).toMatch(/fast-forward/);
    expect(git(ctx.root, "rev-parse", "HEAD")).toBe(head);
  });

  it("upstream 없는 새 브랜치: GIT_NO_UPSTREAM → setUpstream으로 푸시", async () => {
    git(ctx.root, "switch", "-q", "-c", "feat/x");
    await writeFile(join(ctx.root, "e.ts"), "e");
    git(ctx.root, "add", ".");
    git(ctx.root, "commit", "-qm", "e");
    expect(await gitPush(ctx.root, false)).toMatchObject({ ok: false, error: { code: "GIT_NO_UPSTREAM" } });
    expect((await gitPush(ctx.root, true)).ok).toBe(true);
    expect(git(ctx.root, "rev-parse", "--abbrev-ref", "feat/x@{upstream}").trim()).toBe("origin/feat/x");
  });

  it("원격 이름이 origin이 아니어도 게시 (목업 08-10): 하나뿐인 원격으로, 확인 시트와 같은 대상", async () => {
    git(ctx.root, "remote", "rename", "origin", "github");
    git(ctx.root, "switch", "-q", "-c", "feat/y");
    expect(await gitPublishTarget(ctx.root)).toEqual({
      ok: true,
      value: { remote: "github", branch: "feat/y", url: ctx.remote },
    });
    expect((await gitPush(ctx.root, true)).ok).toBe(true);
    expect(git(ctx.root, "rev-parse", "--abbrev-ref", "feat/y@{upstream}").trim()).toBe("github/feat/y");
  });

  it("원격을 고를 수 없으면 게시하지 않고 이유", async () => {
    git(ctx.root, "remote", "remove", "origin");
    expect(await gitPublishTarget(ctx.root)).toEqual({ ok: true, value: null });
    expect(await gitPush(ctx.root, true)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining("게시할 원격") },
    });
  });

  it("init: 저장소가 아닌 폴더를 저장소로", async () => {
    const plain = await mkdtemp(join(tmpdir(), "ade-plain-"));
    expect((await gitInit(plain)).ok).toBe(true);
    expect(await gitStatus(plain)).toMatchObject({ ok: true, value: { branch: expect.anything() } });
  });

  it("내 커밋 추가 줄 (HB-03): 다른 사람 커밋·lock 파일 제외, 저장소가 아니면 null", async () => {
    await writeFile(join(ctx.root, "b.ts"), "1\n2\n3\n");
    await writeFile(join(ctx.root, "package-lock.json"), "{\n}\n");
    git(ctx.root, "add", ".");
    git(ctx.root, "commit", "-qm", "mine");
    await writeFile(join(ctx.root, "c.ts"), "x\n");
    git(ctx.root, "add", ".");
    execFileSync("git", ["-c", "user.email=o@o", "-c", "user.name=o", "commit", "-qm", "other"], { cwd: ctx.root });
    const result = await gitAuthoredLines(ctx.root, Date.now() - 3_600_000);
    expect(result.ok && result.value !== NO_AUTHOR_EMAIL && result.value?.map((commit) => commit.added)).toEqual([
      3, 1,
    ]);
    const plain = await mkdtemp(join(tmpdir(), "ade-plain-"));
    expect(await gitAuthoredLines(plain, 0)).toEqual({ ok: true, value: null });
  });

  it("user.email이 없으면 0줄 대신 noEmail (HB-03)", async () => {
    const repo = await mkdtemp(join(tmpdir(), "ade-noemail-"));
    git(repo, "init", "-q");
    await writeFile(join(repo, "a.ts"), "1\n");
    git(repo, "add", ".");
    git(repo, "commit", "-qm", "init");
    // 전역·시스템 설정의 이메일도 보지 않게
    const saved = { global: process.env["GIT_CONFIG_GLOBAL"], system: process.env["GIT_CONFIG_NOSYSTEM"] };
    process.env["GIT_CONFIG_GLOBAL"] = "/dev/null";
    process.env["GIT_CONFIG_NOSYSTEM"] = "1";
    const result = await gitAuthoredLines(repo, 0).finally(() => {
      saved.global === undefined
        ? delete process.env["GIT_CONFIG_GLOBAL"]
        : (process.env["GIT_CONFIG_GLOBAL"] = saved.global);
      saved.system === undefined
        ? delete process.env["GIT_CONFIG_NOSYSTEM"]
        : (process.env["GIT_CONFIG_NOSYSTEM"] = saved.system);
    });
    expect(result).toEqual({ ok: true, value: NO_AUTHOR_EMAIL });
  });

  it("numstat 파서: 바이너리(-)·lock 파일 제외", () => {
    const out = "\x001700000000\n\n3\t1\tsrc/a.ts\n-\t-\timg.png\n9\t0\tyarn.lock\n\x001700000100\n\n2\t0\tb.ts\n";
    expect(parseAuthoredNumstat(out)).toEqual([
      { at: 1_700_000_000_000, added: 3 },
      { at: 1_700_000_100_000, added: 2 },
    ]);
  });

  it("push에 force 계열 인자가 존재하지 않는다 (PRD 5.5)", async () => {
    const source = await readFile(join(import.meta.dirname, "commands.mts"), "utf8");
    const pushBody = source.slice(source.indexOf("export const gitPush"), source.indexOf("export const gitLog"));
    expect(pushBody.length).toBeGreaterThan(0);
    expect(pushBody).not.toMatch(/--force|--force-with-lease|"-f"|\+[a-z]/);
  });
});

describe("gitStagedDiff (커밋 메시지 생성)", () => {
  it("staged가 없으면 바뀐 파일 전체(untracked 포함), 인덱스는 그대로", async () => {
    await writeFile(join(ctx.root, "a.ts"), "a2\n");
    await writeFile(join(ctx.root, "new.ts"), "n\n");
    const result = await gitStagedDiff(ctx.root);
    const diff = result.ok ? result.value.diff : "";
    expect(diff).toContain("diff --git a/a.ts b/a.ts");
    expect(diff).toContain("diff --git a/new.ts b/new.ts");
    expect(git(ctx.root, "diff", "--cached", "--name-only")).toBe("");
  });

  it("staged가 있으면 staged 파일만", async () => {
    await writeFile(join(ctx.root, "a.ts"), "a2\n");
    await writeFile(join(ctx.root, "new.ts"), "n\n");
    await gitStage(ctx.root, [p("new.ts")]);
    const result = await gitStagedDiff(ctx.root);
    const diff = result.ok ? result.value.diff : "";
    expect(diff).toContain("diff --git a/new.ts b/new.ts");
    expect(diff).not.toContain("a/a.ts");
  });

  it("바뀐 파일이 없으면 빈 diff", async () => {
    expect(await gitStagedDiff(ctx.root)).toMatchObject({ ok: true, value: { diff: "" } });
  });
});

describe("gitCreateBranch (GT-14)", () => {
  it("이름 검증 후 새 브랜치로 전환, 작업 트리 변경 유지", async () => {
    await writeFile(join(ctx.root, "a.ts"), "wip\n");
    expect(await gitCreateBranch(ctx.root, "feat/새-기능")).toEqual({ ok: true, value: { branch: "feat/새-기능" } });
    expect(git(ctx.root, "branch", "--show-current").trim()).toBe("feat/새-기능");
    expect(git(ctx.root, "status", "--porcelain").trim()).toBe("M a.ts");
  });

  it.each(["bad name", "a..b", "-x", "ends.lock", "x~1", ""])("잘못된 이름 %j → INVALID_INPUT", async (name) => {
    expect(await gitCreateBranch(ctx.root, name)).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } });
  });

  it("이미 있는 브랜치는 GIT_FAILED", async () => {
    expect(await gitCreateBranch(ctx.root, "main")).toMatchObject({ ok: false, error: { code: "GIT_FAILED" } });
  });
});

describe("gitHunks (거터)", () => {
  it("작업 트리 ↔ 인덱스 hunk, untracked는 빈 목록", async () => {
    await writeFile(join(ctx.root, "a.ts"), "a\nb\n");
    await writeFile(join(ctx.root, "new.ts"), "n\n");
    expect(await gitHunks(ctx.root, p("a.ts"))).toEqual({
      ok: true,
      value: [{ oldStart: 1, oldLines: 0, newStart: 2, newLines: 1, lines: [{ type: "add", text: "b" }] }],
    });
    expect(await gitHunks(ctx.root, p("new.ts"))).toEqual({ ok: true, value: [] });
  });
});

describe("gitBlame (줄별 작성자)", () => {
  it("커밋한 줄은 작성자, 커밋 전 줄은 null", async () => {
    await writeFile(join(ctx.root, "a.ts"), "a\nb\n");
    git(ctx.root, "-c", "user.name=신재일", "commit", "-qam", "second", "--author=신재일 <s@s>");
    await writeFile(join(ctx.root, "a.ts"), "a\nb\nc\n");
    expect(await gitBlame(ctx.root, p("a.ts"))).toEqual({ ok: true, value: ["t", "신재일", null] });
  });

  it("untracked 파일·커밋 없는 저장소는 빈 목록", async () => {
    await writeFile(join(ctx.root, "new.ts"), "n\n");
    expect(await gitBlame(ctx.root, p("new.ts"))).toEqual({ ok: true, value: [] });
    const fresh = await mkdtemp(join(tmpdir(), "ade-blame-fresh-"));
    git(fresh, "init", "-q");
    await writeFile(join(fresh, "a.ts"), "a\n");
    expect(await gitBlame(fresh, p("a.ts"))).toEqual({ ok: true, value: [] });
  });
});

describe("gitShow (diff 원본)", () => {
  it("HEAD·인덱스 내용, 없는 파일은 null", async () => {
    await writeFile(join(ctx.root, "a.ts"), "staged\n");
    git(ctx.root, "add", "a.ts");
    await writeFile(join(ctx.root, "a.ts"), "worktree\n");
    expect(await gitShow(ctx.root, p("a.ts"), "HEAD")).toEqual({ ok: true, value: { text: "a\n" } });
    expect(await gitShow(ctx.root, p("a.ts"), "INDEX")).toEqual({ ok: true, value: { text: "staged\n" } });
    expect(await gitShow(ctx.root, p("new.ts"), "HEAD")).toEqual({ ok: true, value: { text: null } });
  });

  it("커밋 전 저장소의 HEAD는 없으므로 null", async () => {
    const fresh = await mkdtemp(join(tmpdir(), "ade-fresh-"));
    git(fresh, "init", "-q");
    await writeFile(join(fresh, "x.ts"), "x");
    expect(await gitShow(fresh, p("x.ts"), "HEAD")).toEqual({ ok: true, value: { text: null } });
  });
});

describe("브랜치 메뉴 (GT-09)", () => {
  it("로컬(현재·upstream·앞섬)과 원격 목록, 원격 HEAD 별칭은 뺌", async () => {
    git(ctx.root, "switch", "-q", "-c", "feat/a");
    await writeFile(join(ctx.root, "a.ts"), "export {};\n");
    git(ctx.root, "add", ".");
    git(ctx.root, "commit", "-qm", "a");
    git(ctx.root, "switch", "-q", "main");
    git(ctx.root, "remote", "set-head", "origin", "main");
    const result = await gitBranches(ctx.root);
    expect(result.ok).toBe(true);
    const branches = result.ok ? result.value : { local: [], remote: [] };
    expect(branches.local.map((branch) => [branch.name, branch.current])).toEqual(
      expect.arrayContaining([
        ["main", true],
        ["feat/a", false],
      ]),
    );
    expect(branches.local.find((branch) => branch.name === "main")?.upstream).toBe("origin/main");
    expect(branches.remote.map((branch) => branch.name)).toEqual(["origin/main"]);
  });

  it("원격 브랜치를 고르면 같은 이름의 로컬 추적 브랜치를 만들어 전환", async () => {
    git(ctx.root, "switch", "-q", "-c", "feat/remote");
    git(ctx.root, "push", "-q", "-u", "origin", "feat/remote");
    git(ctx.root, "switch", "-q", "main");
    git(ctx.root, "branch", "-q", "-D", "feat/remote");
    const result = await gitSwitch(ctx.root, "origin/feat/remote", true);
    expect(result).toMatchObject({ ok: true, value: { branch: "feat/remote" } });
    expect(git(ctx.root, "rev-parse", "--abbrev-ref", "HEAD").trim()).toBe("feat/remote");
    expect(git(ctx.root, "rev-parse", "--abbrev-ref", "@{u}").trim()).toBe("origin/feat/remote");
  });

  it("커밋하지 않은 변경이 대상과 겹치면 원인 + 다음 행동 (stash하지 않음)", async () => {
    git(ctx.root, "switch", "-q", "-c", "feat/b");
    await writeFile(join(ctx.root, "a.ts"), "b 브랜치\n");
    git(ctx.root, "commit", "-qam", "b");
    git(ctx.root, "switch", "-q", "main");
    await writeFile(join(ctx.root, "a.ts"), "로컬 수정\n");
    const result = await gitSwitch(ctx.root, "feat/b", false);
    expect(result).toMatchObject({
      ok: false,
      error: { message: "커밋하지 않은 변경 사항이 전환 대상과 충돌합니다. 커밋하거나 되돌린 뒤 전환하세요." },
    });
    expect(git(ctx.root, "rev-parse", "--abbrev-ref", "HEAD").trim()).toBe("main");
  });
});

describe("커밋 변경 파일·커밋 diff 원본 (최근 커밋 펼치기)", () => {
  it("name-status: 추가·수정·삭제·이름 변경(새 경로)", async () => {
    await writeFile(join(ctx.root, "b.ts"), "b\n");
    await writeFile(join(ctx.root, "a.ts"), "a2\n");
    git(ctx.root, "add", ".");
    git(ctx.root, "commit", "-qm", "two");
    const hash = git(ctx.root, "rev-parse", "HEAD").trim();
    const result = await gitCommitFiles(ctx.root, hash);
    expect(result.ok && result.value).toEqual([
      { path: "a.ts", change: "modified" },
      { path: "b.ts", change: "added" },
    ]);
    git(ctx.root, "mv", "b.ts", "c.ts");
    git(ctx.root, "commit", "-qm", "rename");
    const renamed = await gitCommitFiles(ctx.root, git(ctx.root, "rev-parse", "HEAD").trim());
    expect(renamed.ok && renamed.value).toEqual([{ path: "c.ts", change: "renamed" }]);
  });

  it("커밋과 부모(^)의 파일 내용, 첫 커밋의 부모는 없음(null)", async () => {
    await writeFile(join(ctx.root, "a.ts"), "a2\n");
    git(ctx.root, "commit", "-qam", "two");
    const hash = git(ctx.root, "rev-parse", "HEAD").trim();
    expect(await gitShow(ctx.root, p("a.ts"), hash)).toEqual({ ok: true, value: { text: "a2\n" } });
    expect(await gitShow(ctx.root, p("a.ts"), `${hash}^`)).toEqual({ ok: true, value: { text: "a\n" } });
    const root = git(ctx.root, "rev-list", "--max-parents=0", "HEAD").trim();
    expect(await gitShow(ctx.root, p("a.ts"), `${root}^`)).toEqual({ ok: true, value: { text: null } });
  });

  it("계약: 커밋 참조는 해시 형식만 (옵션 주입 방지)", () => {
    expect(CommitRefSchema.safeParse("a1b2c3d").success).toBe(true);
    expect(CommitRefSchema.safeParse("a1b2c3d^").success).toBe(true);
    expect(CommitRefSchema.safeParse("--output=/tmp/x").success).toBe(false);
    expect(CommitRefSchema.safeParse("HEAD~1").success).toBe(false);
  });
});

describe("hunk 하나만 stage (GT-15)", () => {
  it("두 군데 바꾼 파일에서 첫 hunk만 인덱스로, 둘째는 작업 트리에 남음", async () => {
    const lines = Array.from({ length: 12 }, (_, index) => `line ${index + 1}`);
    await writeFile(join(ctx.root, "m.ts"), `${lines.join("\n")}\n`);
    git(ctx.root, "add", ".");
    git(ctx.root, "commit", "-qm", "m");
    const changed = lines.map((line, index) => (index === 1 ? "first change" : index === 10 ? "second change" : line));
    await writeFile(join(ctx.root, "m.ts"), `${changed.join("\n")}\n`);
    const hunks = await gitHunks(ctx.root, p("m.ts"));
    expect(hunks.ok && hunks.value.length).toBe(2);
    const first = hunks.ok ? hunks.value[0] : undefined;
    expect(first && (await gitStageHunk(ctx.root, p("m.ts"), first)).ok).toBe(true);
    const staged = git(ctx.root, "diff", "--cached", "-U0", "--", "m.ts");
    expect(staged).toContain("+first change");
    expect(staged).not.toContain("second change");
    expect(git(ctx.root, "diff", "-U0", "--", "m.ts")).toContain("+second change");
  });

  it("hunk 되돌리기: 그 변경만 작업 트리에서 버리고 다른 변경은 남김", async () => {
    const lines = Array.from({ length: 12 }, (_, index) => `line ${index + 1}`);
    await writeFile(join(ctx.root, "r.ts"), `${lines.join("\n")}\n`);
    git(ctx.root, "add", ".");
    git(ctx.root, "commit", "-qm", "r");
    const changed = lines.map((line, index) => (index === 1 ? "first change" : index === 10 ? "second change" : line));
    await writeFile(join(ctx.root, "r.ts"), `${changed.join("\n")}\n`);
    const hunks = await gitHunks(ctx.root, p("r.ts"));
    const first = hunks.ok ? hunks.value[0] : undefined;
    expect(first && (await gitRevertHunk(ctx.root, p("r.ts"), first)).ok).toBe(true);
    const text = await readFile(join(ctx.root, "r.ts"), "utf8");
    expect(text).toContain("line 2\n");
    expect(text).not.toContain("first change");
    expect(text).toContain("second change");
  });
});

describe("pickPublishRemote · redactRemoteUrl", () => {
  it("remote.pushDefault → origin → 하나뿐인 원격, 여럿인데 정할 수 없으면 null", () => {
    expect(pickPublishRemote(["fork", "origin"], "fork")).toBe("fork");
    expect(pickPublishRemote(["fork", "origin"], "gone")).toBe("origin");
    expect(pickPublishRemote(["github"], null)).toBe("github");
    expect(pickPublishRemote(["a", "b"], null)).toBeNull();
    expect(pickPublishRemote([], null)).toBeNull();
  });

  it("주소의 사용자 정보(토큰)는 가림, ssh 주소는 그대로", () => {
    expect(redactRemoteUrl("https://jay:ghp_secret@github.com/jay/app.git")).toBe("https://github.com/jay/app.git");
    expect(redactRemoteUrl("git@github.com:jay/app.git")).toBe("git@github.com:jay/app.git");
    expect(redactRemoteUrl("/tmp/remote.git")).toBe("/tmp/remote.git");
  });
});

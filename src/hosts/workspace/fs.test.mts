import { execFileSync } from "node:child_process";
import { chmod, lstat, mkdir, mkdtemp, readdir, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";
import { MAX_TEXT_FILE_BYTES } from "#shared/domain/fs.mts";
import {
  createEntry,
  importEntry,
  listDir,
  moveEntry,
  readFile,
  writeErrorOf,
  writeFile as writeProjectFile,
} from "./fs.mts";

const p = (path: string): ProjectPath => path as ProjectPath;
const ctx = { root: "" };

beforeEach(async () => {
  ctx.root = await mkdtemp(join(tmpdir(), "ade-fs-"));
});

describe("readFile", () => {
  it("텍스트 파일은 내용과 mtime을 돌려준다", async () => {
    await writeFile(join(ctx.root, "a.ts"), "const a = 1;\n");
    const result = await readFile(ctx.root, p("a.ts"));
    const { mtimeMs } = await stat(join(ctx.root, "a.ts"));
    expect(result).toEqual({ ok: true, value: { kind: "text", text: "const a = 1;\n", mtimeMs } });
  });

  it("첫 8KB에 NUL 바이트가 있으면 binary", async () => {
    await writeFile(join(ctx.root, "img.bin"), Buffer.from([0x89, 0x50, 0x00, 0x47]));
    expect(await readFile(ctx.root, p("img.bin"))).toEqual({ ok: true, value: { kind: "binary", size: 4 } });
  });

  it("5MB를 넘으면 내용을 읽지 않고 tooLarge", async () => {
    await writeFile(join(ctx.root, "big.txt"), Buffer.alloc(MAX_TEXT_FILE_BYTES + 1, 0x61));
    expect(await readFile(ctx.root, p("big.txt"))).toEqual({
      ok: true,
      value: { kind: "tooLarge", size: MAX_TEXT_FILE_BYTES + 1 },
    });
  });

  it("없는 파일은 FILE_NOT_FOUND", async () => {
    expect(await readFile(ctx.root, p("none.ts"))).toMatchObject({ ok: false, error: { code: "FILE_NOT_FOUND" } });
  });

  it("절대 경로는 프로젝트 밖 파일도 읽고 쓴다 (검토 패널)", async () => {
    const outside = join(await mkdtemp(join(tmpdir(), "ade-ext-")), "notes.md");
    await writeFile(outside, "old");
    const { mtimeMs } = await stat(outside);
    expect((await writeProjectFile(ctx.root, p(outside), "new", mtimeMs)).ok).toBe(true);
    expect(await readFile(ctx.root, p(outside))).toMatchObject({ ok: true, value: { kind: "text", text: "new" } });
  });
});

describe("writeFile", () => {
  it("expectedMtimeMs가 현재와 같으면 저장하고 새 mtime을 돌려준다", async () => {
    await writeFile(join(ctx.root, "a.ts"), "old");
    const { mtimeMs } = await stat(join(ctx.root, "a.ts"));
    const result = await writeProjectFile(ctx.root, p("a.ts"), "new", mtimeMs);
    expect(result.ok).toBe(true);
    expect(await readFile(ctx.root, p("a.ts"))).toMatchObject({ ok: true, value: { kind: "text", text: "new" } });
  });

  it("쓰기 권한이 없으면 영어·절대 경로 대신 원인 + 다음 행동 (FILE_WRITE_FAILED)", async () => {
    await writeFile(join(ctx.root, "ro.ts"), "old");
    await chmod(join(ctx.root, "ro.ts"), 0o444);
    const { mtimeMs } = await stat(join(ctx.root, "ro.ts"));
    const result = await writeProjectFile(ctx.root, p("ro.ts"), "new", mtimeMs);
    await chmod(join(ctx.root, "ro.ts"), 0o644);
    expect(result).toMatchObject({ ok: false, error: { code: "FILE_WRITE_FAILED" } });
    const message = result.ok ? "" : result.error.message;
    expect(message).toContain("쓰기 권한이 없습니다 (EACCES)");
    expect(message).not.toContain(ctx.root);
  });

  it("모르는 쓰기 오류는 원래 메시지", () => {
    expect(writeErrorOf(new Error("boom"))).toEqual({ code: "FILE_WRITE_FAILED", message: "boom" });
  });

  it("expectedMtimeMs가 현재와 다르면 FILE_CHANGED_EXTERNALLY (ED-03)", async () => {
    await writeFile(join(ctx.root, "a.ts"), "old");
    const result = await writeProjectFile(ctx.root, p("a.ts"), "new", 1);
    expect(result).toMatchObject({ ok: false, error: { code: "FILE_CHANGED_EXTERNALLY" } });
  });

  it("expectedMtimeMs가 null이면 새 파일을 폴더까지 만든다", async () => {
    const result = await writeProjectFile(ctx.root, p("src/new/b.ts"), "b", null);
    expect(result.ok).toBe(true);
    expect(await readFile(ctx.root, p("src/new/b.ts"))).toMatchObject({ ok: true, value: { text: "b" } });
  });

  it("expectedMtimeMs가 null인데 파일이 이미 있으면 FILE_CHANGED_EXTERNALLY", async () => {
    await writeFile(join(ctx.root, "a.ts"), "old");
    const result = await writeProjectFile(ctx.root, p("a.ts"), "new", null);
    expect(result).toMatchObject({ ok: false, error: { code: "FILE_CHANGED_EXTERNALLY" } });
  });
});

describe("listDir", () => {
  it("폴더 먼저, 이름은 숫자를 인식해 오름차순", async () => {
    await mkdir(join(ctx.root, "b-dir"));
    await mkdir(join(ctx.root, "a-dir"));
    await Promise.all(["file10.ts", "file2.ts", "Z.ts"].map((name) => writeFile(join(ctx.root, name), "")));
    const result = await listDir(ctx.root, p(""));
    expect(result.ok && result.value.map((entry) => entry.name)).toEqual([
      "a-dir",
      "b-dir",
      "file2.ts",
      "file10.ts",
      "Z.ts",
    ]);
  });

  it("하위 폴더 항목의 path는 루트 기준 POSIX 경로", async () => {
    await mkdir(join(ctx.root, "src"));
    await writeFile(join(ctx.root, "src", "a.ts"), "");
    const result = await listDir(ctx.root, p("src"));
    expect(result).toEqual({ ok: true, value: [{ name: "a.ts", path: "src/a.ts", type: "file", ignored: false }] });
  });

  it("무시 파일 확인은 fsmonitor 데몬을 띄우지 않음 (사용자 전역 core.fsmonitor=true여도, 16.3 I3)", async () => {
    // 받은 인자에 fsmonitor 끄기가 있을 때만 stdin 이름을 무시 대상으로 돌려주는 가짜 git
    const bin = await mkdtemp(join(tmpdir(), "ade-fake-git-"));
    await writeFile(
      join(bin, "git"),
      '#!/bin/sh\ncase "$*" in *core.fsmonitor=false*) cat ;; *) cat > /dev/null ;; esac\n',
    );
    await chmod(join(bin, "git"), 0o755);
    await writeFile(join(ctx.root, "a.ts"), "");
    vi.stubEnv("PATH", `${bin}:/usr/bin:/bin`);
    const result = await listDir(ctx.root, p(""));
    vi.unstubAllEnvs();
    expect(result).toMatchObject({ ok: true, value: [{ name: "a.ts", ignored: true }] });
  });

  it("node_modules·.gitignore 대상은 ignored(흐리게), .git·.DS_Store는 숨김 (FM-02)", async () => {
    execFileSync("git", ["init", "-q"], { cwd: ctx.root });
    await writeFile(join(ctx.root, ".gitignore"), "dist/\n*.log\n");
    await mkdir(join(ctx.root, "node_modules"));
    await mkdir(join(ctx.root, "dist"));
    await writeFile(join(ctx.root, "debug.log"), "");
    await writeFile(join(ctx.root, "index.ts"), "");
    await writeFile(join(ctx.root, ".DS_Store"), "");
    const result = await listDir(ctx.root, p(""));
    const ignored = result.ok ? Object.fromEntries(result.value.map((entry) => [entry.name, entry.ignored])) : {};
    expect(ignored).toEqual({
      dist: true,
      node_modules: true,
      ".gitignore": false,
      "debug.log": true,
      "index.ts": false,
    });
  });

  it("git 저장소가 아닌 큰 폴더(1만 개)도 Host를 죽이지 않고 목록을 돌려준다 (check-ignore EPIPE)", async () => {
    await mkdir(join(ctx.root, "many"));
    await Promise.all(
      Array.from({ length: 10_000 }, (_, index) => writeFile(join(ctx.root, "many", `f${index}.ts`), "")),
    );
    const result = await listDir(ctx.root, p("many"));
    expect(result.ok && result.value.length).toBe(10_000);
  });

  it("git 저장소가 아니면 기본 목록만 ignored", async () => {
    await mkdir(join(ctx.root, "node_modules"));
    await writeFile(join(ctx.root, "debug.log"), "");
    const result = await listDir(ctx.root, p(""));
    expect(result.ok && result.value.map((entry) => [entry.name, entry.ignored])).toEqual([
      ["node_modules", true],
      ["debug.log", false],
    ]);
  });

  it("프로젝트 밖을 가리키는 심볼릭 링크 폴더는 목록을 거부한다", async () => {
    const outside = await mkdtemp(join(tmpdir(), "ade-out-"));
    execFileSync("ln", ["-s", outside, join(ctx.root, "out")]);
    expect(await listDir(ctx.root, p("out"))).toMatchObject({ ok: false, error: { code: "PATH_OUTSIDE_WORKSPACE" } });
  });
});

describe("createEntry", () => {
  it("빈 파일을 중간 폴더까지 만든다", async () => {
    expect(await createEntry(ctx.root, p("src/new/a.ts"), "file")).toEqual({ ok: true, value: {} });
    expect(await readFile(ctx.root, p("src/new/a.ts"))).toMatchObject({ ok: true, value: { kind: "text", text: "" } });
  });

  it("폴더를 만든다", async () => {
    await createEntry(ctx.root, p("a/b"), "dir");
    expect((await stat(join(ctx.root, "a/b"))).isDirectory()).toBe(true);
  });

  it("이미 있으면 덮어쓰지 않고 FILE_EXISTS", async () => {
    await writeFile(join(ctx.root, "a.ts"), "keep");
    expect(await createEntry(ctx.root, p("a.ts"), "file")).toMatchObject({ ok: false, error: { code: "FILE_EXISTS" } });
    expect(await readFile(ctx.root, p("a.ts"))).toMatchObject({ ok: true, value: { text: "keep" } });
  });
});

describe("moveEntry", () => {
  it("이름을 바꾸고 없는 대상 폴더는 만든다", async () => {
    await writeFile(join(ctx.root, "a.ts"), "a");
    expect(await moveEntry(ctx.root, p("a.ts"), p("lib/b.ts"))).toEqual({ ok: true, value: {} });
    expect(await readFile(ctx.root, p("lib/b.ts"))).toMatchObject({ ok: true, value: { text: "a" } });
    expect(await readFile(ctx.root, p("a.ts"))).toMatchObject({ ok: false });
  });

  it("심볼릭 링크는 링크 자체만 옮기고 가리키는 폴더는 그대로", async () => {
    await mkdir(join(ctx.root, "packages/core"), { recursive: true });
    await symlink("packages/core", join(ctx.root, "core"));
    expect(await moveEntry(ctx.root, p("core"), p("core2"))).toEqual({ ok: true, value: {} });
    expect((await lstat(join(ctx.root, "core2"))).isSymbolicLink()).toBe(true);
    expect((await stat(join(ctx.root, "packages/core"))).isDirectory()).toBe(true);
  });

  it("대상이 있으면 FILE_EXISTS", async () => {
    await writeFile(join(ctx.root, "a.ts"), "a");
    await writeFile(join(ctx.root, "b.ts"), "b");
    expect(await moveEntry(ctx.root, p("a.ts"), p("b.ts"))).toMatchObject({
      ok: false,
      error: { code: "FILE_EXISTS" },
    });
  });

  it("대소문자만 바꾸는 이름 변경은 허용", async () => {
    await writeFile(join(ctx.root, "a.ts"), "a");
    expect(await moveEntry(ctx.root, p("a.ts"), p("A.ts"))).toEqual({ ok: true, value: {} });
    expect(await readdir(ctx.root)).toEqual(["A.ts"]);
  });

  it("폴더를 자기 하위로 옮기면 INVALID_INPUT", async () => {
    await mkdir(join(ctx.root, "src"));
    expect(await moveEntry(ctx.root, p("src"), p("src/inner"))).toMatchObject({
      ok: false,
      error: { code: "INVALID_INPUT" },
    });
  });

  it("원본이 없으면 FILE_NOT_FOUND", async () => {
    expect(await moveEntry(ctx.root, p("none.ts"), p("b.ts"))).toMatchObject({
      ok: false,
      error: { code: "FILE_NOT_FOUND" },
    });
  });
});

describe("importEntry", () => {
  it("밖의 파일·폴더를 하위까지 복사하고 원본은 남긴다, 이미 있으면 FILE_EXISTS", async () => {
    const outside = await mkdtemp(join(tmpdir(), "ade-src-"));
    await mkdir(join(outside, "pkg", "lib"), { recursive: true });
    await writeFile(join(outside, "pkg", "lib", "a.ts"), "a");
    await writeFile(join(outside, "note.md"), "n");
    await mkdir(join(ctx.root, "src"));

    expect(await importEntry(ctx.root, join(outside, "pkg"), p("src/pkg"))).toEqual({ ok: true, value: {} });
    expect(await importEntry(ctx.root, join(outside, "note.md"), p("note.md"))).toEqual({ ok: true, value: {} });
    expect(await readdir(join(ctx.root, "src", "pkg", "lib"))).toEqual(["a.ts"]);
    expect(await readdir(outside)).toEqual(["note.md", "pkg"]);
    expect(await importEntry(ctx.root, join(outside, "note.md"), p("note.md"))).toMatchObject({
      ok: false,
      error: { code: "FILE_EXISTS" },
    });
    expect(await importEntry(ctx.root, join(outside, "none"), p("none"))).toMatchObject({
      ok: false,
      error: { code: "FILE_NOT_FOUND" },
    });
  });
});

import { mkdtemp, mkdir, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { guardPath, isInside } from "./path-guard.mts";

describe("isInside", () => {
  it.each([
    ["/p", "/p", true],
    ["/p", "/p/a/b.ts", true],
    ["/p", "/p/..foo", true],
    ["/p", "/p/../q", false],
    ["/p", "/q", false],
    ["/p", "/pp/a", false],
  ])("root %s, target %s → %s", (root, target, expected) => expect(isInside(root, target)).toBe(expected));
});

describe("guardPath", () => {
  const dirs = { root: "", outside: "" };

  beforeAll(async () => {
    const base = await mkdtemp(join(tmpdir(), "ade-guard-"));
    dirs.root = join(base, "project");
    dirs.outside = join(base, "outside");
    await mkdir(join(dirs.root, "src"), { recursive: true });
    await mkdir(dirs.outside);
    await writeFile(join(dirs.root, "src", "a.ts"), "");
    await writeFile(join(dirs.outside, "secret"), "");
    await symlink(dirs.outside, join(dirs.root, "link-out"));
  });

  it("프로젝트 안의 기존 파일을 허용한다", async () => {
    const result = await guardPath([dirs.root], join(dirs.root, "src", "a.ts"));
    expect(result.ok).toBe(true);
  });

  it("아직 없는 새 파일은 부모 폴더 기준으로 허용한다", async () => {
    const result = await guardPath([dirs.root], join(dirs.root, "src", "new.ts"));
    expect(result.ok).toBe(true);
  });

  it("바깥을 가리키는 심볼릭 링크를 거부한다", async () => {
    const result = await guardPath([dirs.root], join(dirs.root, "link-out", "secret"));
    expect(result).toMatchObject({ ok: false, error: { code: "PATH_OUTSIDE_WORKSPACE" } });
  });

  it("상위 경로 탈출을 거부한다", async () => {
    const result = await guardPath([dirs.root], join(dirs.root, "..", "outside", "secret"));
    expect(result).toMatchObject({ ok: false, error: { code: "PATH_OUTSIDE_WORKSPACE" } });
  });
});

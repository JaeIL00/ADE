import { mkdir, mkdtemp, realpath, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { ProjectPath } from "#shared/domain/brand.mts";

// 메뉴 부분은 Electron이 필요해 경로 검증만 확인
vi.mock("electron", () => ({ BrowserWindow: {}, Menu: {} }));
const { resolveProjectPath } = await import("./file-actions.mts");
const { guardEntry } = await import("../hosts/workspace/path-guard.mts");

const p = (path: string): ProjectPath => path as ProjectPath;

describe("resolveProjectPath", () => {
  it("앱이 연 프로젝트 안의 경로는 절대 경로로 풀어준다", async () => {
    const root = await mkdtemp(join(tmpdir(), "ade-fa-"));
    await mkdir(join(root, "src"));
    const result = await resolveProjectPath([root], root, p("src"));
    expect(result).toMatchObject({ ok: true });
    expect(result.ok && result.value.endsWith("/src")).toBe(true);
  });

  it("알 수 없는 루트는 PATH_OUTSIDE_WORKSPACE", async () => {
    const root = await mkdtemp(join(tmpdir(), "ade-fa-"));
    expect(await resolveProjectPath([], root, p("a.ts"))).toMatchObject({
      ok: false,
      error: { code: "PATH_OUTSIDE_WORKSPACE" },
    });
  });

  it("심볼릭 링크로 프로젝트 밖을 가리키면 거부", async () => {
    const root = await mkdtemp(join(tmpdir(), "ade-fa-"));
    const outside = await mkdtemp(join(tmpdir(), "ade-out-"));
    await symlink(outside, join(root, "link"));
    expect(await resolveProjectPath([root], root, p("link/x"))).toMatchObject({
      ok: false,
      error: { code: "PATH_OUTSIDE_WORKSPACE" },
    });
  });

  it("항목 자체 검증(휴지통): 심볼릭 링크는 가리키는 곳이 아닌 링크 경로", async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "ade-fa-")));
    await mkdir(join(root, "src"));
    await symlink("src", join(root, "link"));
    expect(await resolveProjectPath([root], root, p("link"), guardEntry)).toEqual({
      ok: true,
      value: join(root, "link"),
    });
  });

  it.each([".", "./"])("항목 자체 검증(휴지통): 프로젝트 루트(%s)는 거부", async (path) => {
    const root = await mkdtemp(join(tmpdir(), "ade-fa-"));
    expect(await resolveProjectPath([root], root, p(path), guardEntry)).toMatchObject({
      ok: false,
      error: { code: "PATH_OUTSIDE_WORKSPACE" },
    });
  });
});

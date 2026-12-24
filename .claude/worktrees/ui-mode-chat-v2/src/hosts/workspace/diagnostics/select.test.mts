import { chmod, mkdir, mkdtemp, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findOnPath, findTsProjectDir, nativeTscPath, pickProvider, planProvider, tsMajor } from "./select.mts";

describe("pickProvider", () => {
  it.each([
    ["7.0.2", true, "lsp"],
    ["7.1.0-dev.20260101", false, "lsp"],
    ["6.0.2", true, "tsserver"],
    ["5.9.3", true, "tsserver"],
    [undefined, true, "bundled"],
    [undefined, false, "bundled"],
    ["garbage", true, "bundled"],
    ["6.0.2", false, "nodeMissing"],
    ["5.4.0", false, "nodeMissing"],
  ] as const)("%s (node %s) → %s", (version, node, kind) => {
    expect(pickProvider(version, node)).toBe(kind);
  });

  it("tsMajor", () => {
    expect(tsMajor("v6.0.0-beta")).toBe(6);
    expect(tsMajor("x")).toBeNull();
  });
});

describe("findOnPath · nativeTscPath", () => {
  it("PATH 앞쪽 실행 파일, 없거나 실행 권한 없으면 null", async () => {
    const a = await mkdtemp(join(tmpdir(), "ade-path-a-"));
    const b = await mkdtemp(join(tmpdir(), "ade-path-b-"));
    await writeFile(join(b, "node"), "");
    await chmod(join(b, "node"), 0o755);
    expect(await findOnPath("node", `${a}:${b}`)).toBe(join(b, "node"));
    expect(await findOnPath("node", a)).toBeNull();
    await writeFile(join(a, "tsc"), "");
    expect(await findOnPath("tsc", a)).toBeNull();
    expect(await findOnPath("node", undefined)).toBeNull();
  });

  it("플랫폼별 경로", () => {
    expect(nativeTscPath("/nm", "darwin", "arm64")).toBe("/nm/@typescript/typescript-darwin-arm64/lib/tsc");
    expect(nativeTscPath("/nm", "win32", "x64")).toBe("/nm/@typescript/typescript-win32-x64/lib/tsc.exe");
  });
});

// 임시 프로젝트 (tsconfig·typescript 버전 지정)
const project = async (tsVersion: string | null, tsconfig = true): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), "ade-diag-"));
  tsconfig && (await writeFile(join(root, "tsconfig.json"), "{}"));
  tsVersion && (await mkdir(join(root, "node_modules", "typescript"), { recursive: true }));
  tsVersion &&
    (await writeFile(join(root, "node_modules", "typescript", "package.json"), JSON.stringify({ version: tsVersion })));
  return root;
};

describe("planProvider", () => {
  const nodeDir = async (): Promise<string> => {
    const dir = await mkdtemp(join(tmpdir(), "ade-node-"));
    await writeFile(join(dir, "node"), "");
    await chmod(join(dir, "node"), 0o755);
    return dir;
  };

  it("tsconfig 없으면 진단 안 함", async () => {
    expect(await planProvider(await project("7.0.2", false), "")).toEqual({
      kind: "unavailable",
      reason: "noTsconfig",
    });
  });

  it("TS 6 + node → tsserver.js를 node로", async () => {
    const root = await project("6.0.2");
    await mkdir(join(root, "node_modules", "typescript", "lib"), { recursive: true });
    await writeFile(join(root, "node_modules", "typescript", "lib", "tsserver.js"), "");
    const dir = await nodeDir();
    expect(await planProvider(root, dir)).toEqual({
      kind: "tsserver",
      version: "6.0.2",
      server: {
        command: join(dir, "node"),
        args: [join(root, "node_modules", "typescript", "lib", "tsserver.js"), "--disableAutomaticTypingAcquisition"],
      },
    });
  });

  it("TS 6인데 tsserver.js가 없으면 binaryMissing", async () => {
    expect(await planProvider(await project("6.0.2"), await nodeDir())).toEqual({
      kind: "unavailable",
      reason: "binaryMissing",
      version: "6.0.2",
    });
  });

  it("TS 6 + node 없음 → 안내", async () => {
    expect(await planProvider(await project("5.9.3"), "")).toEqual({
      kind: "unavailable",
      reason: "nodeMissing",
      version: "5.9.3",
    });
  });

  it("TS 7 + 네이티브 실행 파일 → 직접 실행", async () => {
    const root = await project("7.0.2");
    const exe = nativeTscPath(join(root, "node_modules"));
    await mkdir(join(exe, ".."), { recursive: true });
    await writeFile(exe, "");
    expect(await planProvider(root, "")).toEqual({
      kind: "lsp",
      version: "7.0.2",
      server: { command: exe, args: ["--lsp", "--stdio"] },
    });
  });

  it("TS 없음 → 앱 번들 TS 7", async () => {
    const plan = await planProvider(await project(null), "");
    expect(plan).toMatchObject({ kind: "bundled", server: { args: ["--lsp", "--stdio"] } });
    expect(plan.kind === "bundled" && plan.version).toMatch(/^7\./);
  });

  it("루트에 tsconfig가 없으면 하위 폴더 tsconfig + 그 옆 typescript 사용", async () => {
    const root = await project(null, false);
    const sub = await project("5.9.3");
    const nested = join(root, "modules", "electron");
    await mkdir(join(root, "modules"), { recursive: true });
    await rename(sub, nested);
    await mkdir(join(nested, "node_modules", "typescript", "lib"), { recursive: true });
    await writeFile(join(nested, "node_modules", "typescript", "lib", "tsserver.js"), "");
    const dir = await nodeDir();
    expect(await planProvider(root, dir)).toEqual({
      kind: "tsserver",
      version: "5.9.3",
      server: {
        command: join(dir, "node"),
        args: [join(nested, "node_modules", "typescript", "lib", "tsserver.js"), "--disableAutomaticTypingAcquisition"],
      },
    });
  });
});

describe("findTsProjectDir", () => {
  const touch = async (path: string): Promise<void> => {
    await mkdir(join(path, ".."), { recursive: true });
    await writeFile(path, "{}");
  };

  it("루트 tsconfig가 우선", async () => {
    const root = await project(null);
    await touch(join(root, "a", "tsconfig.json"));
    expect(await findTsProjectDir(root)).toBe(root);
  });

  it("가장 얕은 하위 tsconfig (node_modules·숨김 폴더는 건너뜀)", async () => {
    const root = await project(null, false);
    await touch(join(root, "node_modules", "x", "tsconfig.json"));
    await touch(join(root, ".claude", "wt", "tsconfig.json"));
    await touch(join(root, "modules", "electron", "tests", "e2e", "tsconfig.json"));
    await touch(join(root, "modules", "electron", "tsconfig.json"));
    expect(await findTsProjectDir(root)).toBe(join(root, "modules", "electron"));
  });

  it("탐색 깊이를 넘거나 없으면 null", async () => {
    const root = await project(null, false);
    await touch(join(root, "a", "b", "c", "d", "e", "tsconfig.json"));
    expect(await findTsProjectDir(root)).toBeNull();
  });
});

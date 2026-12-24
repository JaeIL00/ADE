import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { listProjectFiles } from "./file-index.mts";

const makeTree = async (): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), "ade-index-"));
  await mkdir(join(root, "src"), { recursive: true });
  await mkdir(join(root, "node_modules", "x"), { recursive: true });
  await writeFile(join(root, "src", "a.ts"), "");
  await writeFile(join(root, "README.md"), "");
  await writeFile(join(root, "node_modules", "x", "i.js"), "");
  return root;
};

describe("listProjectFiles", () => {
  it("git 저장소: .gitignore 제외, 추적 안 된 새 파일 포함", async () => {
    const root = await makeTree();
    await writeFile(join(root, ".gitignore"), "node_modules\n");
    execFileSync("git", ["init", "-q"], { cwd: root });
    execFileSync("git", ["add", "README.md"], { cwd: root });
    expect([...(await listProjectFiles(root))].sort()).toEqual([".gitignore", "README.md", "src/a.ts"]);
  });

  it("git 저장소가 아니면 직접 훑고 node_modules는 건너뜀", async () => {
    const root = await makeTree();
    expect([...(await listProjectFiles(root))].sort()).toEqual(["README.md", "src/a.ts"]);
  });
});

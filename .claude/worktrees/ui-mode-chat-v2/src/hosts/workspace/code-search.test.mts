import { mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { searchCode } from "./code-search.mts";

describe("searchCode", () => {
  it("내용에 검색어가 든 파일만 경로 순으로, 바이너리·심볼릭 링크는 건너뛴다", async () => {
    const root = await mkdtemp(join(tmpdir(), "ade-grep-"));
    const outside = await mkdtemp(join(tmpdir(), "ade-grep-out-"));
    await mkdir(join(root, "src"));
    await writeFile(join(root, "src/b.ts"), "import x from './a.tif';\n");
    await writeFile(join(root, "a.md"), "TIF 이미지\n");
    await writeFile(join(root, "none.ts"), "nothing\n");
    await writeFile(join(root, "bin.dat"), Buffer.from([0x74, 0x69, 0x66, 0x00]));
    await writeFile(join(outside, "secret.txt"), "tif\n");
    await symlink(join(outside, "secret.txt"), join(root, "link.txt"));
    const files = ["src/b.ts", "a.md", "none.ts", "bin.dat", "link.txt", "missing.ts"];
    const result = await searchCode(root, files, "tif", false);
    expect(result.truncated).toBe(false);
    expect(result.files.map((file) => [file.path, file.count])).toEqual([
      ["a.md", 1],
      ["src/b.ts", 1],
    ]);
  });
});

import { mkdir, mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { prepareAttachments } from "./attachments.mts";

const ctx = { root: "", outside: "", uploads: "", n: 0 };
const deps = () => ({ uploadsDir: ctx.uploads, newId: () => `id${(ctx.n += 1)}` });

beforeEach(async () => {
  const base = await mkdtemp(join(tmpdir(), "ade-attach-"));
  ctx.root = join(base, "project");
  ctx.outside = join(base, "outside");
  ctx.uploads = join(base, "uploads");
  ctx.n = 0;
  await mkdir(join(ctx.root, "src"), { recursive: true });
  await mkdir(ctx.outside);
  await writeFile(join(ctx.root, "src", "App.tsx"), "x");
  await writeFile(join(ctx.outside, "error.log"), "boom");
  await writeFile(join(ctx.outside, "shot.png"), Buffer.from([1, 2, 3]));
});

describe("prepareAttachments", () => {
  it("프로젝트 파일은 @경로, 밖의 파일은 uploads에 복사, 이미지는 base64", async () => {
    const [project, file, image] = await prepareAttachments(
      [join(ctx.root, "src", "App.tsx"), join(ctx.outside, "error.log"), join(ctx.outside, "shot.png")],
      ctx.root,
      deps(),
    );
    expect(project).toEqual({ kind: "project", id: "id1", name: "App.tsx", path: "src/App.tsx" });
    expect(file).toMatchObject({ kind: "file", path: join(ctx.uploads, "id2", "error.log"), size: 4 });
    expect(await readFile(join(ctx.uploads, "id2", "error.log"), "utf8")).toBe("boom");
    expect(image).toMatchObject({ kind: "image", mediaType: "image/png", data: "AQID" });
  });

  it("프로젝트 밖을 가리키는 링크는 밖의 파일로 (경로 가드), 없는 파일은 거부, 프로젝트 안 폴더는 @경로/", async () => {
    await symlink(join(ctx.outside, "error.log"), join(ctx.root, "link.log"));
    const [linked, missing, folder] = await prepareAttachments(
      [join(ctx.root, "link.log"), join(ctx.root, "nope.txt"), join(ctx.root, "src")],
      ctx.root,
      deps(),
    );
    expect(linked?.kind).toBe("file");
    expect(missing).toMatchObject({ kind: "rejected", reason: "파일을 찾을 수 없습니다." });
    expect(folder).toMatchObject({ kind: "project", name: "src", path: "src/" });
  });
});

import { copyFile, mkdir, readFile, realpath, stat } from "node:fs/promises";
import { basename, isAbsolute, join, relative } from "node:path";
import { type Attachment, classifyAttachment } from "#shared/domain/attachment.mts";

export type PrepareDeps = {
  // 앱 데이터 폴더의 uploads (Agent Host가 additionalDirectories로 읽기 허용)
  readonly uploadsDir: string;
  readonly newId: () => string;
};

// 프로젝트 기준 경로 (실제 경로로 비교, 밖이면 null)
const projectPathOf = (root: string, path: string): string | null => {
  const rel = relative(root, path);
  return rel === "" || rel.startsWith("..") || isAbsolute(rel) ? null : rel;
};

// 파일 하나 준비: 분류 후 이미지는 base64, 밖의 파일은 uploads/<id>/에 복사
const prepareOne = async (path: string, root: string | null, deps: PrepareDeps): Promise<Attachment> => {
  const id = deps.newId();
  const name = basename(path);
  const info = await stat(path).catch(() => null);
  const real = info ? await realpath(path) : path;
  const projectPath = root ? projectPathOf(root, real) : null;
  const kind = info
    ? classifyAttachment({ name, size: info.size, projectPath, isDirectory: info.isDirectory() })
    : { kind: "rejected" as const, reason: "파일을 찾을 수 없습니다." };
  switch (kind.kind) {
    case "image":
      return {
        kind: "image",
        id,
        name,
        mediaType: kind.mediaType,
        size: info?.size ?? 0,
        data: (await readFile(real)).toString("base64"),
      };
    case "project":
      // 폴더는 끝에 / (칩·프롬프트에서 폴더임이 보이게, @src/components/)
      return { kind: "project", id, name, path: `${projectPath ?? name}${info?.isDirectory() ? "/" : ""}` };
    case "file": {
      const dir = join(deps.uploadsDir, id);
      await mkdir(dir, { recursive: true });
      const target = join(dir, name);
      await copyFile(real, target);
      return { kind: "file", id, name, path: target, size: info?.size ?? 0 };
    }
    case "rejected":
      return { kind: "rejected", id, name, reason: kind.reason };
  }
};

/**
 * 첨부 준비 (M3-04, UP-02~04): 절대 경로는 Main의 파일 대화상자·드롭(getPathForFile)에서만 옴
 * @param root - 열린 프로젝트 루트 (없으면 모두 프로젝트 밖으로 취급)
 */
export const prepareAttachments = async (
  paths: readonly string[],
  root: string | null,
  deps: PrepareDeps,
): Promise<readonly Attachment[]> => {
  const realRoot = root ? await realpath(root).catch(() => root) : null;
  return Promise.all(
    paths.map((path) =>
      prepareOne(path, realRoot, deps).catch((error: unknown): Attachment => ({
        kind: "rejected",
        id: deps.newId(),
        name: basename(path),
        reason: `첨부하지 못했습니다. ${String(error)}`,
      })),
    ),
  );
};

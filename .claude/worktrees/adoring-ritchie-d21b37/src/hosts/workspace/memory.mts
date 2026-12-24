import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { type MemoryScope, appendMemory, memoryEntryOf } from "#shared/domain/memory.mts";
import { type IpcResult, ipcError } from "#shared/ipc/rpc.mts";
import { err, ok } from "#shared/result.mts";
import { runGit } from "./git/run.mts";

// 저장 위치별 실제 경로와 보여 줄 경로
const locate = (
  root: string,
  configDir: string,
  scope: MemoryScope,
): { readonly file: string; readonly path: string } =>
  scope === "project"
    ? { file: join(root, "CLAUDE.md"), path: "CLAUDE.md" }
    : { file: join(configDir, "CLAUDE.md"), path: join(configDir, "CLAUDE.md").replace(homedir(), "~") };

/**
 * CLAUDE.md 끝에 규칙 한 줄 (목업 14-11 # 메모리): 없으면 만듦, 다른 내용은 그대로
 * @returns 보여 줄 경로 · 프로젝트 파일이면 프로젝트 기준 경로(편집기로 열 수 있게)
 */
export const appendMemoryFile = async (
  root: string,
  configDir: string,
  scope: MemoryScope,
  text: string,
): Promise<IpcResult<{ readonly path: string; readonly projectPath: string | null }>> => {
  const { file, path } = locate(root, configDir, scope);
  const existing = await readFile(file, "utf8").catch(() => "");
  const failed = await mkdir(dirname(file), { recursive: true })
    .then(() => writeFile(file, appendMemory(existing, memoryEntryOf(text))))
    .then(
      () => null,
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    );
  return failed === null
    ? ok({ path, projectPath: scope === "project" ? path : null })
    : err(ipcError("FILE_WRITE_FAILED", failed));
};

/**
 * 프로젝트 CLAUDE.md가 Git에 추적되는지 (목업 14-11 "Git에 포함"): 저장하면 변경으로 보이고 커밋하면 팀과 공유됨
 * 저장소가 아니거나 파일이 없으면 false
 */
export const projectMemoryTracked = async (root: string): Promise<IpcResult<{ readonly tracked: boolean }>> =>
  ok({ tracked: (await runGit(root, ["ls-files", "--error-unmatch", "--", "CLAUDE.md"])).ok });
